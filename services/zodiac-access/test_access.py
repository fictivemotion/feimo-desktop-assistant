"""Offline tests. No production paths, identities, codes or credentials are used."""
import concurrent.futures
import contextlib
import hashlib
import http.client
import io
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from access import (BASE, DOMAIN, LEASE, MAX_BODY, PREFETCH, TRIAL, Problem,
                    Server, Store, compact, decode, encode, initialize)


class Client:
    def __init__(self, same_install=None):
        self.key = Ed25519PrivateKey.generate()
        self.device = encode(self.key.public_key().public_bytes(
            serialization.Encoding.Raw, serialization.PublicFormat.Raw))
        self.install = same_install or secrets.token_hex(32)

    def body(self, action, code="", offset=0, nonce=None):
        ts = int(time.time()) + offset
        nonce = nonce or encode(secrets.token_bytes(16))
        message = "\n".join([DOMAIN, action, self.device, str(ts), nonce, code, self.install])
        body = dict(device=self.device, install=self.install, nonce=nonce, ts=ts,
                    proof=encode(self.key.sign(message.encode("ascii"))))
        if action == "activate":
            body["code"] = code
        return body


class Fixtures(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.state = self.root / "state"
        initialize(self.state)
        self.store = Store(self.state)
        self.client = Client()

    def claims(self, reply):
        payload = decode(reply["payload"])
        self.store.public.verify(decode(reply["signature"], 64), payload)
        return json.loads(payload)

    def call(self, action, code="", client=None):
        request = (client or self.client).body(action, code)
        result = self.store.post(action, request)
        claims = self.claims(result)
        for field in ("device", "install", "nonce"):
            self.assertEqual(claims[field], request[field])
        self.assertEqual(claims["product"], "feimo-zodiac")
        self.assertEqual(claims["v"], 1)
        return result, claims

    def issue(self, seats=1):
        return self.store.issue(seats, 1)[0]

    def authorize(self, result):
        self.store.authorize("Bearer " + result["ticket"])


class Lifecycle(Fixtures):
    def test_no_reinitialization_or_missing_state(self):
        old = self.store.pem()
        with self.assertRaises(ValueError):
            initialize(self.state)
        self.assertEqual(Store(self.state).pem(), old)
        (self.state / "material.key").write_bytes(secrets.token_bytes(32))
        with self.assertRaises(ValueError):
            Store(self.state)
        (self.state / "licenses.sqlite3").unlink()
        with self.assertRaises(FileNotFoundError):
            Store(self.state)
        self.assertFalse((self.state / "licenses.sqlite3").exists())

    def test_trial_clock_not_reset_by_poll_retry_restart_or_reinstall(self):
        start = 1800000000
        with patch("access.time.time", return_value=start):
            unused, status = self.call("status")
            self.assertEqual(status["state"], "unused")
            self.assertEqual(status["exp"], start + PREFETCH)
            self.assertNotIn("key", status)
            self.authorize(unused)
            trial, status = self.call("trial")
            self.assertEqual(status["state"], "trial")
            self.assertEqual(status["exp"], start + TRIAL)
            self.assertEqual(status["trialEnd"], start + 60)
            self.assertEqual(decode(status["key"]), self.store.material)
            self.assertNotIn("key", json.loads(decode(trial["ticket"].split(".")[0])))
            self.authorize(trial)
            with self.assertRaisesRegex(Problem, "unauthorized"):
                self.authorize(unused)
        with patch("access.time.time", return_value=start + 59):
            self.store = Store(self.state)
            self.authorize(trial)
            self.assertEqual(self.call("trial")[1]["exp"], start + TRIAL)
            self.assertEqual(self.call("status")[1]["exp"], start + TRIAL)
            replacement = Client(self.client.install)
            self.assertEqual(self.call("trial", client=replacement)[1]["state"], "expired")
        with patch("access.time.time", return_value=start + 60):
            with self.assertRaisesRegex(Problem, "unauthorized"):
                self.authorize(trial)
            for action in ("status", "trial"):
                result, status = self.call(action)
                self.assertEqual(status["state"], "expired")
                self.assertNotIn("key", status)
                self.assertNotIn("ticket", result)
                self.assertEqual(status["exp"], 0)
                self.assertEqual(self.call(action, client=replacement)[1]["state"], "expired")

    def test_replay_failed_calls_clock_and_proof(self):
        body = self.client.body("status")
        self.store.post("status", body)
        with self.assertRaisesRegex(Problem, "replay"):
            Store(self.state).post("status", body)
        bad = self.client.body("activate", "INVALID")
        with self.assertRaisesRegex(Problem, "invalid_code"):
            self.store.post("activate", bad)
        with self.assertRaisesRegex(Problem, "replay"):
            self.store.post("activate", bad)
        for offset in (-130, 130):
            with self.assertRaisesRegex(Problem, "clock_skew"):
                self.store.post("trial", self.client.body("trial", offset=offset))
        for k, v in [("install", secrets.token_hex(32)), ("nonce", encode(os.urandom(16))),
                     ("proof", "not-a-valid-signature"), ("device", Client().device)]:
            forged = dict(self.client.body("trial"), **{k: v})
            with self.assertRaisesRegex(Problem, "bad_proof"):
                self.store.post("trial", forged)
        with self.assertRaisesRegex(Problem, "bad_proof"):
            self.store.post("trial", self.client.body("status"))
        with self.assertRaisesRegex(Problem, "invalid_request"):
            self.store.post("status", dict(body, extra="untrusted"))
        self.assertEqual(self.call("status")[1]["state"], "unused")

    def test_device_cannot_be_moved_to_restart_trial(self):
        self.call("trial")
        self.client.install = secrets.token_hex(32)
        with self.assertRaisesRegex(Problem, "bad_proof"):
            self.call("trial")

    def test_receipt_and_binding_revocation(self):
        issued = self.issue()
        code = issued["code"].replace("-", " ").lower()
        _, status = self.call("activate", code)
        self.assertEqual(status["state"], "active")
        self.assertEqual(status["exp"] - status["iat"], LEASE)
        self.assertEqual(decode(status["key"]), self.store.material)
        self.assertEqual(self.call("trial")[1]["state"], "active")
        self.assertEqual(self.call("activate", code)[1]["binding"], status["binding"])
        with self.assertRaisesRegex(Problem, "already_active"):
            self.call("activate", self.issue()["code"])
        with self.assertRaisesRegex(Problem, "seat_limit"):
            self.call("activate", code, Client())
        result, _ = self.call("status")
        self.authorize(result)
        self.store.authorize("Bearer " + result["payload"] + "." + result["signature"])
        record = self.store.records(lookup=code)[0]
        self.assertEqual(record["used"], 1)
        self.assertEqual(record["bindings"][0]["hint"], status["hint"])
        self.assertNotIn(issued["code"], str(record))
        self.assertNotIn(self.client.device, str(record))
        self.store.manage(issued["id"], revoke=True)
        with self.assertRaisesRegex(Problem, "unauthorized"):
            self.authorize(result)
        self.assertEqual(self.call("status")[1]["state"], "expired")
        with self.assertRaisesRegex(Problem, "revoked"):
            self.call("activate", code)

    def test_reinstall_requires_code_and_invalidates_old_binding(self):
        issued = self.issue()
        replacement = Client(same_install=self.client.install)
        original, state = self.call("activate", issued["code"])
        self.assertEqual(self.call("status", client=replacement)[1]["state"], "expired")
        new, new_state = self.call("activate", issued["code"], replacement)
        self.assertEqual(new_state["state"], "active")
        self.assertNotEqual(state["binding"], new_state["binding"])
        self.assertEqual(self.store.records()[0]["used"], 1)
        self.authorize(new)
        with self.assertRaises(Problem):
            self.authorize(original)
        self.assertEqual(self.call("trial")[1]["state"], "expired")

    def test_selective_transfer_rotates_code(self):
        issued = self.issue(2)
        first, state = self.call("activate", issued["code"])
        second, _ = self.call("activate", issued["code"], Client())
        with self.assertRaises(ValueError):
            self.store.manage(issued["id"], binding="unknown")
        transfer = self.store.manage(issued["id"], binding=state["binding"])
        self.assertEqual(transfer["released"], 1)
        self.assertNotEqual(transfer["code"], issued["code"])
        self.authorize(second)
        with self.assertRaises(Problem):
            self.authorize(first)
        with self.assertRaisesRegex(Problem, "invalid_code"):
            self.call("activate", issued["code"])
        renewed, _ = self.call("activate", transfer["code"], Client())
        self.authorize(renewed)
        self.assertEqual(self.store.manage(issued["id"])["released"], 2)
        self.assertEqual(self.store.records()[0]["used"], 0)

    def test_device_and_code_not_stored_raw(self):
        issued = self.issue()
        self.call("activate", issued["code"])
        for file in self.state.glob("*.sqlite3*"):
            raw = file.read_bytes()
            for val in (issued["code"], self.client.install, self.client.device):
                self.assertFalse(val.encode("ascii") in raw)

    def test_concurrent_trial_and_seats(self):
        def trial(_):
            return self.call("trial", client=Client(self.client.install))[1]["state"]
        code = self.issue(2)["code"]

        def bind(_):
            try:
                return self.call("activate", code, Client())[1]["state"]
            except Problem as e:
                return e.code

        with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
            trials = list(pool.map(trial, range(12)))
            states = list(pool.map(bind, range(12)))
        self.assertEqual(trials.count("trial"), 1)
        self.assertEqual(trials.count("expired"), 11)
        self.assertEqual(states.count("active"), 2)
        self.assertEqual(states.count("seat_limit"), 10)
        self.assertEqual(self.store.records()[0]["used"], 2)

    @unittest.skipUnless(shutil.which("node"), "Node.js optional for interop")
    def test_node_request_and_signature(self):
        script = r"""
const {generateKeyPairSync,randomBytes,sign}=require('node:crypto')
const {privateKey,publicKey}=generateKeyPairSync('ed25519')
const device=publicKey.export({format:'jwk'}).x
const nonce=randomBytes(16).toString('base64url'), ts=Math.floor(Date.now()/1000)
const install=randomBytes(32).toString('hex')
const body=['feimo-zodiac-v1','trial',device,String(ts),nonce,'',install].join('\n')
const proof=sign(null,Buffer.from(body),privateKey).toString('base64url')
process.stdout.write(JSON.stringify({device,install,nonce,ts,proof}))
"""
        body = json.loads(subprocess.check_output(["node", "-e", script]))
        response = self.store.post("trial", body)
        value = dict(response, pem=self.store.pem().decode("ascii"))
        verify = r"""
const {verify}=require('node:crypto')
const {payload,signature,pem}=JSON.parse(require('node:fs').readFileSync(0,'utf8'))
const data=Buffer.from(payload,'base64url')
if(!verify(null,data,pem,Buffer.from(signature,'base64url')))process.exit(1)
if(JSON.parse(data).state!=='trial')process.exit(2)
"""
        subprocess.run(["node", "-e", verify], input=compact(value), check=True)



class Transport(Fixtures):
    def setUp(self):
        super().setUp()
        self.group = "aabbcc001122"
        self.assets = self.root / "assets"
        version = self.assets / self.group
        version.mkdir(parents=True)
        self.data = secrets.token_bytes(275000)
        (version / "dragon.fmz").write_bytes(self.data)
        (version / "manifest.json").write_bytes(b"not for download")
        (version / ".hidden.fmz").write_bytes(b"hidden")
        self.path = BASE + "assets/" + self.group + "/dragon.fmz"
        self.server = Server(self.store, self.assets, 0)
        self.addCleanup(self.server.server_close)
        self.assertEqual(self.server.server_address[0], "127.0.0.1")
        thread = threading.Thread(target=self.server.serve_forever, args=(0.015,), daemon=True)
        thread.start()
        self.addCleanup(self.server.shutdown)

    def send(self, method, path, payload=None, **headers):
        kwargs = {"headers": headers}
        if payload is not None:
            kwargs["body"] = compact(payload) if isinstance(payload, dict) else payload
            kwargs["headers"].setdefault("Content-Type", "application/json; charset=utf-8")
        with contextlib.closing(http.client.HTTPConnection(
                *self.server.server_address, timeout=8)) as c:
            c.request(method, path, **kwargs)
            res = c.getresponse()
            return res.status, dict(res.getheaders()), res.read()

    def get(self, ticket, value=None, path=None, method="GET", **headers):
        auth = {"Authorization": "Bearer " + ticket}
        if value is not None:
            auth["Range"] = value
        return self.send(method, path or self.path, **auth, **headers)

    def test_full_http_flow(self):
        request = self.client.body("status")
        status, headers, body = self.send("POST", BASE + "status", request)
        self.assertEqual(status, 200)
        self.assertIn("no-store", headers["Cache-Control"])
        result = json.loads(body)
        self.assertEqual(self.claims(result)["state"], "unused")
        self.assertEqual(self.send("POST", BASE + "status", request)[0], 409)
        self.assertEqual(self.get(result["ticket"])[2], self.data)
        status, _, body = self.send("POST", BASE + "trial", self.client.body("trial"))
        self.assertEqual(status, 200)
        self.assertEqual(self.claims(json.loads(body))["state"], "trial")
        activation = self.client.body("activate", self.issue()["code"])
        status, _, body = self.send("POST", BASE + "activate", activation)
        self.assertEqual(status, 200)
        result = json.loads(body)
        self.assertEqual(self.claims(result)["state"], "active")
        self.assertEqual(self.get(result["ticket"])[2], self.data)

    def test_range_resume_head_and_validators(self):
        response, _ = self.call("status")
        ticket = response["ticket"]
        status, headers, data = self.get(ticket, method="HEAD")
        self.assertEqual((status, data), (200, b""))
        self.assertEqual(int(headers["Content-Length"]), len(self.data))
        self.assertEqual(headers["Accept-Ranges"], "bytes")
        top = self.get(ticket, "bytes=0-127")
        self.assertEqual(top[0], 206)
        self.assertEqual(top[1]["Content-Range"], "bytes 0-127/%d" % len(self.data))
        rest = self.get(ticket, "bytes=128-", **{"If-Range": headers["ETag"]})
        self.assertEqual(top[2] + rest[2], self.data)
        self.assertEqual(self.get(ticket, "bytes=-18")[2], self.data[-18:])
        self.assertEqual(self.get(ticket, "bytes=24-31", **{"If-Range": "stale"})[0], 200)
        for parsed in ("garbage", "bytes=99-2", "bytes=9-20,30-40", "bytes=-0",
                       "bytes=275000-", "bytes=-", "bytes=92233720368547758070000-"):
            status, headers, body = self.get(ticket, parsed)
            self.assertEqual(status, 416)
            self.assertEqual(headers["Content-Range"], "bytes */275000")
            self.assertEqual(body, b"")

    def test_wrong_ticket_and_path(self):
        result, _ = self.call("status")
        ticket = result["ticket"]
        self.assertEqual(self.send("GET", self.path)[0], 403)
        self.assertEqual(self.get("bad")[0], 403)
        self.assertEqual(self.get(ticket + "X")[0], 403)
        for file in ["../dragon.fmz", "no-such.fmz", "manifest.json", ".hidden.fmz",
                     "dragon.fmz?token=a", "%2E%2E%2Fsigning.key", r"..\signing.key",
                     "dragon.fmz#test", "dragon.fmz/", "dragon+test.fmz"]:
            path = BASE + "assets/" + self.group + "/" + file
            self.assertEqual(self.get(ticket, path=path)[0], 404)
        with patch("access.time.time", return_value=int(time.time()) + PREFETCH + 1):
            self.assertEqual(self.get(ticket)[0], 403)

    def test_symlink_outside_root(self):
        target = self.assets / self.group / "link.fmz"
        try:
            target.symlink_to(self.state / "material.key")
        except OSError:
            self.skipTest("symlink unavailable to current test account")
        ticket = self.call("status")[0]["ticket"]
        self.assertEqual(self.get(ticket, path=self.path.replace("dragon", "link"))[0], 404)

    def test_nginx_acceleration(self):
        self.server.accel = True
        ticket = self.call("status")[0]["ticket"]
        code, headers, data = self.get(ticket)
        self.assertEqual((code, data), (200, b""))
        self.assertEqual(headers["X-Accel-Redirect"], "/__feimo_zodiac/" + self.group + "/dragon.fmz")
        self.assertNotIn("X-Accel-Redirect", self.get("wrong")[1])
        self.assertEqual(self.send("GET", headers["X-Accel-Redirect"])[0], 404)

    def test_malformed_bodies_never_logged(self):
        path = BASE + "status"
        capture = io.StringIO()
        with contextlib.redirect_stderr(capture), contextlib.redirect_stdout(capture):
            for body in (b"\xff", b'{"device":1,"device":2}', b"[]", b"{", b"null"):
                self.assertEqual(self.send("POST", path, body)[0], 400)
            self.assertEqual(self.send("POST", path, b"x" * (MAX_BODY + 1))[0], 413)
            self.assertEqual(self.send("POST", path, b"{}", **{"Content-Type": "text/plain"})[0],
                             415)
            self.assertEqual(self.send("POST", BASE + "issue", {})[0], 404)
            self.assertEqual(self.send("GET", path + "?does-not-belong-in-logs")[0], 404)
        self.assertEqual(capture.getvalue(), "")

    def test_throttle_is_separate_from_downloads_and_other_clients(self):
        ticket = self.call("status")[0]["ticket"]
        for i in range(18):
            status, _, body = self.send("POST", BASE + "activate", b"{}")
        self.assertEqual(status, 429)
        self.assertEqual(json.loads(body)["error"], "rate_limited")
        self.assertEqual(self.get(ticket, "bytes=0-7")[0], 206)
        self.assertEqual(self.send("POST", BASE + "activate", b"{}",
                                   **{"X-Real-IP": "192.0.2.1"})[0], 400)

    def test_unavailable_closed(self):
        with patch.object(self.store, "post", side_effect=RuntimeError("private")):
            status, _, body = self.send("POST", BASE + "trial", self.client.body("trial"))
            self.assertEqual(status, 503)
            self.assertEqual(json.loads(body), {"error": "unavailable"})


class Cli(unittest.TestCase):
    def test_admin_commands(self):
        with tempfile.TemporaryDirectory() as tmp:
            args = [sys.executable, "-B", str(Path(__file__).with_name("access.py")),
                    "--state", str(Path(tmp) / "licenses")]

            def cli(*cmd):
                return subprocess.check_output(args + list(cmd))

            public = cli("init")
            self.assertEqual(public, cli("public-key"))
            self.assertTrue(public.startswith(b"-----BEGIN PUBLIC KEY"))
            self.assertNotIn(b"PRIVATE", public)
            output = json.loads(cli("issue", "--count", "2", "--seats", "3"))
            self.assertEqual(len(output), 2)
            self.assertEqual(len(json.loads(cli("list", "--limit", "1"))), 1)
            self.assertEqual(json.loads(cli("show", "1"))[0]["seats"], 3)
            self.assertTrue(json.loads(cli("revoke", "1"))["revoked"])


if __name__ == "__main__":
    unittest.main()
