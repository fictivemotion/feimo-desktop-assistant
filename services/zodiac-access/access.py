#!/usr/bin/env python3
"""FeiMo Zodiac. Offline administrator CLI and loopback-only license service."""
import argparse
import base64
import binascii
import collections
import contextlib
import getpass
import hashlib
import ipaddress
import json
import os
import re
import secrets
import signal
import sqlite3
import stat
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey, Ed25519PublicKey,
)

BASE = "/feimo-api/zodiac/v1/"
PRODUCT = "feimo-zodiac"
DOMAIN = "feimo-zodiac-v1"
ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
CLOCK_SKEW = 120
TRIAL = 60
PREFETCH = 3600
LEASE = 86400
MAX_BODY = 2048
MAX_TOKEN = 3072
CHUNK = 256 * 1024

SCHEMA = """
PRAGMA journal_mode = WAL;
PRAGMA synchronous = FULL;
PRAGMA foreign_keys = ON;
BEGIN IMMEDIATE;
CREATE TABLE settings (k TEXT PRIMARY KEY, value BLOB NOT NULL);
CREATE TABLE licenses (
  id INTEGER PRIMARY KEY,
  digest BLOB NOT NULL UNIQUE,
  seats INTEGER NOT NULL CHECK (seats BETWEEN 1 AND 1000),
  issued INTEGER NOT NULL,
  revoked INTEGER
);
CREATE TABLE installs (
  id BLOB PRIMARY KEY,
  trial_device BLOB NOT NULL,
  trial_end INTEGER NOT NULL
);
CREATE TABLE devices (
  id BLOB PRIMARY KEY,
  install_id BLOB NOT NULL REFERENCES installs(id)
);
CREATE TABLE bindings (
  ref TEXT PRIMARY KEY,
  license_id INTEGER NOT NULL REFERENCES licenses(id),
  install_id BLOB NOT NULL REFERENCES installs(id),
  device BLOB NOT NULL REFERENCES devices(id),
  bound INTEGER NOT NULL,
  released INTEGER
);
CREATE UNIQUE INDEX one_live_binding ON bindings(install_id) WHERE released IS NULL;
CREATE INDEX by_license ON bindings(license_id, released);
CREATE TABLE nonces (digest BLOB PRIMARY KEY, expires INTEGER NOT NULL);
CREATE INDEX expiring ON nonces(expires);
PRAGMA user_version=1;
COMMIT;
"""


class Problem(Exception):
    def __init__(self, status, code):
        super().__init__(code)
        self.status, self.code = status, code


def encode(raw):
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode(text, length=None):
    if not isinstance(text, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", text):
        raise ValueError("base64url")
    raw = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    if encode(raw) != text or (length is not None and len(raw) != length):
        raise ValueError("base64url")
    return raw


def digest(domain, value):
    return hashlib.sha256((DOMAIN + ":" + domain + ":" + value).encode("ascii")).digest()


def compact(payload):
    return json.dumps(payload, separators=(",", ":"), ensure_ascii=True).encode("ascii")


def unique(pairs):
    if len(dict(pairs)) != len(pairs):
        raise ValueError("duplicate fields")
    return dict(pairs)


def new_code():
    return "FM-" + "-".join("".join(secrets.choice(ALPHABET) for _ in range(5))
                            for _ in range(5))


def code_hash(code):
    plain = code.upper().replace("-", "").replace(" ", "")
    if not re.fullmatch("FM[" + ALPHABET + "]{25}", plain):
        raise Problem(400, "invalid_code")
    return digest("code", plain)


def private_file(path, data):
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY | getattr(os, "O_BINARY", 0),
                 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())


def check_mode(path, directory=False):
    details = path.lstat()
    if not (stat.S_ISDIR if directory else stat.S_ISREG)(details.st_mode):
        raise ValueError("unsafe state path")
    if os.name == "posix" and details.st_mode & 0o077:
        raise ValueError("state must be owner-only")


def initialize(state):
    state.mkdir(mode=0o700, parents=True, exist_ok=True)
    check_mode(state, True)
    if any(state.iterdir()):
        raise ValueError("init requires a new or empty directory")
    signer = Ed25519PrivateKey.generate()
    material = secrets.token_bytes(32)
    private_file(state / "signing.key", signer.private_bytes(
        serialization.Encoding.Raw, serialization.PrivateFormat.Raw,
        serialization.NoEncryption()))
    private_file(state / "material.key", material)
    path = state / "licenses.sqlite3"
    private_file(path, b"")
    with contextlib.closing(sqlite3.connect(str(path))) as db:
        db.executescript(SCHEMA)
        with db:
            db.executemany("INSERT INTO settings VALUES (?,?)", [
                ("public", signer.public_key().public_bytes(
                    serialization.Encoding.Raw, serialization.PublicFormat.Raw)),
                ("material", hashlib.sha256(material).digest())
            ])


def validate_post(action, request, now):
    keys = {"device", "ts", "nonce", "proof", "install"}
    if action == "activate":
        keys.add("code")
    if action not in ("status", "activate", "trial") or not isinstance(request, dict):
        raise Problem(400, "invalid_request")
    if set(request) != keys:
        raise Problem(400, "invalid_request")
    ts, device, nonce = request["ts"], request["device"], request["nonce"]
    install, code = request["install"], request.get("code", "")
    if (type(ts) is not int or not isinstance(install, str)
            or not re.fullmatch("[0-9a-f]{64}", install)
            or not isinstance(code, str) or not re.fullmatch(r"[A-Za-z0-9 -]{0,80}", code)):
        raise Problem(400, "invalid_request")
    if abs(now - ts) > CLOCK_SKEW:
        raise Problem(400, "clock_skew")
    try:
        key = Ed25519PublicKey.from_public_bytes(decode(device, 32))
        decode(nonce, 16)
        signature = decode(request["proof"], 64)
        content = "\n".join([DOMAIN, action, device, str(ts), nonce, code, install])
        key.verify(signature, content.encode("ascii"))
    except (InvalidSignature, TypeError, ValueError, binascii.Error):
        raise Problem(403, "bad_proof") from None
    return digest("device", device), digest("install", install)


class Store:
    def __init__(self, state, lease=LEASE):
        if not 60 <= lease <= 7 * LEASE:
            raise ValueError("lease seconds")
        self.lease = lease
        check_mode(state, True)
        for name in ("licenses.sqlite3", "signing.key", "material.key"):
            check_mode(state / name)
        self.uri = (state / "licenses.sqlite3").resolve().as_uri() + "?mode=rw"
        self.signer = Ed25519PrivateKey.from_private_bytes((state / "signing.key").read_bytes())
        self.public = self.signer.public_key()
        self.material = (state / "material.key").read_bytes()
        with self.transaction(False) as db:
            settings = dict(db.execute("SELECT k, value FROM settings"))
            if (db.execute("PRAGMA user_version").fetchone()[0] != 1
                    or db.execute("PRAGMA quick_check").fetchone()[0] != "ok"
                    or len(self.material) != 32
                    or settings.get("material") != hashlib.sha256(self.material).digest()
                    or settings.get("public") != self.public.public_bytes(
                        serialization.Encoding.Raw, serialization.PublicFormat.Raw)):
                raise ValueError("state verification failed")

    def pem(self):
        return self.public.public_bytes(serialization.Encoding.PEM,
                                        serialization.PublicFormat.SubjectPublicKeyInfo)

    @contextlib.contextmanager
    def transaction(self, write=True):
        with contextlib.closing(sqlite3.connect(self.uri, uri=True, isolation_level=None,
                                               timeout=4.0)) as db:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("PRAGMA synchronous=FULL")
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            try:
                yield db
                db.commit()
            except BaseException:
                db.rollback()
                raise

    def issue(self, seats, count):
        if not (1 <= seats <= 1000 and 1 <= count <= 1000):
            raise ValueError("count and seats must be in 1..1000")
        codes = []
        with self.transaction() as db:
            now = int(time.time())
            for _ in range(count):
                code = new_code()
                row = db.execute("INSERT INTO licenses(digest,seats,issued) VALUES(?,?,?)",
                                 (code_hash(code), seats, now))
                codes.append({"id": row.lastrowid, "code": code, "seats": seats})
        return codes

    def records(self, number=None, lookup=None, limit=100, before=None):
        if not 1 <= limit <= 1000:
            raise ValueError("limit")
        predicate, params = "1=1", []
        if lookup is not None:
            predicate, params = "l.digest=?", [code_hash(lookup)]
        elif number is not None:
            predicate, params = "l.id=?", [number]
        elif before is not None:
            predicate, params = "l.id<?", [before]
        with self.transaction(False) as db:
            sql = """SELECT l.id,l.issued,l.seats,l.revoked,
                     (SELECT count(*) FROM bindings WHERE license_id=l.id
                         AND released IS NULL) AS used
                     FROM licenses AS l WHERE """ + predicate + " ORDER BY l.id DESC LIMIT ?"
            records = [dict(r) for r in db.execute(sql, params + [limit])]
            if number is not None or lookup is not None:
                if not records:
                    raise ValueError("unknown id")
                records[0]["bindings"] = [dict(r) for r in db.execute(
                    """SELECT ref,bound,released,lower(substr(hex(device),1,12)) AS hint
                       FROM bindings WHERE license_id=? ORDER BY bound DESC""",
                    (records[0]["id"],))]
        return records

    def manage(self, number, revoke=False, binding=None):
        """Rotate on transfer so a former holder cannot silently reclaim a seat."""
        now = int(time.time())
        with self.transaction() as db:
            row = db.execute("SELECT * FROM licenses WHERE id=?", (number,)).fetchone()
            if not row or row["revoked"] is not None:
                raise ValueError("license unavailable")
            if revoke:
                db.execute("UPDATE licenses SET revoked=? WHERE id=?", (now, number))
            if binding and not revoke:
                count = db.execute("""UPDATE bindings SET released=?
                    WHERE license_id=? AND ref=? AND released IS NULL""",
                                   (now, number, binding)).rowcount
            else:
                count = db.execute("""UPDATE bindings SET released=?
                    WHERE license_id=? AND released IS NULL""", (now, number)).rowcount
            result = {"id": number, "released": count, "revoked": revoke}
            if not revoke:
                if count == 0:
                    raise ValueError("no matching binding")
                code = new_code()
                db.execute("UPDATE licenses SET digest=? WHERE id=?", (code_hash(code), number))
                result["code"] = code
        return result

    @staticmethod
    def current(db, installation):
        return db.execute("""SELECT b.* FROM bindings b JOIN licenses l ON b.license_id=l.id
            WHERE b.install_id=? AND b.released IS NULL AND l.revoked IS NULL""",
                          (installation,)).fetchone()

    @staticmethod
    def state(db, installation, device, now):
        active = Store.current(db, installation)
        trial = db.execute("SELECT trial_device,trial_end FROM installs WHERE id=?",
                           (installation,)).fetchone()
        if trial is None:
            return "unused", 0, ""
        if active is not None and active["device"] == device:
            return "active", trial["trial_end"], active["ref"]
        if (not active and trial["trial_device"] == device and trial["trial_end"] > now):
            return "trial", trial["trial_end"], ""
        return "expired", trial["trial_end"], ""

    @staticmethod
    def register(db, installation, device, trial_end):
        db.execute("""INSERT OR IGNORE INTO installs(id,trial_device,trial_end)
                   VALUES(?,?,?)""", (installation, device, trial_end))
        db.execute("INSERT OR IGNORE INTO devices(id,install_id) VALUES(?,?)",
                   (device, installation))

    def update(self, db, action, request, installation, device, now):
        previous = db.execute("SELECT install_id FROM devices WHERE id=?", (device,)).fetchone()
        if previous is not None and previous["install_id"] != installation:
            raise Problem(403, "bad_proof")
        if action == "status":
            return
        if action == "trial":
            if not db.execute("SELECT 1 FROM installs WHERE id=?", (installation,)).fetchone():
                self.register(db, installation, device, now + TRIAL)
            return
        license_row = db.execute("SELECT * FROM licenses WHERE digest=?",
                                 (code_hash(request["code"]),)).fetchone()
        if not license_row:
            raise Problem(403, "invalid_code")
        if license_row["revoked"] is not None:
            raise Problem(403, "revoked")
        number = license_row["id"]
        active = self.current(db, installation)
        if active is not None:
            if active["license_id"] != number:
                raise Problem(409, "already_active")
            if active["device"] == device:
                return
        else:
            used = db.execute("""SELECT COUNT(*) FROM bindings
                WHERE license_id=? AND released IS NULL""", (number,)).fetchone()[0]
            if used >= license_row["seats"]:
                raise Problem(409, "seat_limit")
        # The entire seat check and binding change share a SQLite IMMEDIATE transaction.
        self.register(db, installation, device, now)
        db.execute("UPDATE installs SET trial_end=MIN(trial_end,?) WHERE id=?",
                   (now, installation))
        if active is not None:
            db.execute("UPDATE bindings SET released=? WHERE ref=?", (now, active["ref"]))
        db.execute("""INSERT INTO bindings(ref,license_id,install_id,device,bound)
                      VALUES(?,?,?,?,?)""",
                   (encode(secrets.token_bytes(16)), number, installation, device, now))

    def post(self, action, request):
        device, installation = validate_post(action, request, int(time.time()))
        spent = digest("nonce", request["device"] + ":" + request["nonce"])
        error = None
        with self.transaction() as db:
            now = int(time.time())
            if abs(now - request["ts"]) > CLOCK_SKEW:
                raise Problem(400, "clock_skew")
            db.execute("DELETE FROM nonces WHERE expires < ?", (now,))
            try:
                db.execute("INSERT INTO nonces VALUES(?,?)", (spent, request["ts"] + CLOCK_SKEW))
            except sqlite3.IntegrityError:
                raise Problem(409, "replay") from None
            db.execute("SAVEPOINT binding")
            try:
                self.update(db, action, request, installation, device, now)
            except Problem as exc:
                db.execute("ROLLBACK TO binding")
                error = exc
            db.execute("RELEASE binding")
            state, end, binding = self.state(db, installation, device, now)
        if error:
            raise error
        expiry = {"trial": end, "active": now + self.lease, "expired": 0,
                  "unused": now + PREFETCH}[state]
        claims = {"v": 1, "product": PRODUCT, "device": request["device"],
                  "install": request["install"], "nonce": request["nonce"], "iat": now,
                  "exp": expiry, "state": state, "trialEnd": end, "binding": binding,
                  "hint": device.hex()[:12]}
        if state in ("active", "trial"):
            claims["key"] = encode(self.material)
        payload = compact(claims)
        reply = {"payload": encode(payload), "signature": encode(self.signer.sign(payload))}
        if expiry:
            ticket = compact({"typ": "asset-v1", "device": device.hex(),
                              "install": installation.hex(), "exp": expiry, "iat": now,
                              "state": state, "binding": binding})
            reply["ticket"] = encode(ticket) + "." + encode(self.signer.sign(ticket))
        return reply

    def authorize(self, authorization):
        deny = Problem(403, "unauthorized")
        if not authorization.startswith("Bearer ") or len(authorization) > MAX_TOKEN:
            raise deny
        try:
            body, signature = authorization[7:].split(".")
            raw = decode(body)
            self.public.verify(decode(signature, 64), raw)
            claims = json.loads(raw)
            if claims.get("typ") == "asset-v1":
                device = bytes.fromhex(claims["device"])
                installation = bytes.fromhex(claims["install"])
            elif claims.get("product") == PRODUCT and claims.get("v") == 1:
                device = digest("device", claims["device"])
                installation = digest("install", claims["install"])
            else:
                raise deny
        except (InvalidSignature, TypeError, ValueError, KeyError, binascii.Error):
            raise deny from None
        with self.transaction(False) as db:
            now = int(time.time())
            if claims["iat"] > now or now >= claims["exp"]:
                raise deny
            state, _, ref = self.state(db, installation, device, now)
            if state == "expired" or state != claims["state"] or ref != claims["binding"]:
                raise deny


class Buckets:
    """Per-client token buckets. Keys are transient and never written to disk."""
    def __init__(self):
        self.lock = threading.Lock()
        self.rows = collections.OrderedDict()

    def consume(self, key, capacity, per_minute):
        now = time.monotonic()
        with self.lock:
            old, last = self.rows.pop(key, (capacity, now))
            current = min(capacity, old + (now - last) * per_minute / 60)
            ok = current >= 1
            self.rows[key] = (current - int(ok), now)
            if len(self.rows) > 32768:
                self.rows.popitem(last=False)
        if not ok:
            raise Problem(429, "rate_limited")


def byte_range(value, size):
    found = re.fullmatch(r"bytes=([0-9]{0,19})-([0-9]{0,19})", value)
    if not found or not any(found.groups()):
        raise Problem(416, "range_not_satisfiable")
    start, end = found.groups()
    if start:
        first, last = int(start), min(int(end), size - 1) if end else size - 1
    else:
        first, last = max(0, size - int(end)), size - 1
    if not 0 <= first <= last < size:
        raise Problem(416, "range_not_satisfiable")
    return first, last


class Handler(BaseHTTPRequestHandler):
    server_version = "FeiMo"
    sys_version = ""
    timeout = 20
    # Each request is proxied. Closing the loopback socket also discards any trailing input.
    protocol_version = "HTTP/1.0"

    def log_message(self, *args):
        pass

    def send_error(self, code, message=None, explain=None):
        self.json_response(code, {"error": "invalid_request"})

    def headers_common(self):
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Connection", "close")

    def json_response(self, status, body):
        raw = compact(body)
        self.send_response(status)
        self.headers_common()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        if status == 429:
            self.send_header("Retry-After", "10")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(raw)

    def guarded(self):
        try:
            self.close_connection = True
            if self.headers.get_all("Transfer-Encoding") or self.headers.get_all("Expect"):
                raise Problem(400, "invalid_request")
            if any(len(self.headers.get_all(h, [])) > 1 for h in (
                    "Authorization", "Content-Length", "Content-Type", "X-Real-IP", "Range")):
                raise Problem(400, "invalid_request")
            try:
                ip = ipaddress.ip_address(self.headers.get("X-Real-IP", self.client_address[0]))
            except ValueError:
                raise Problem(400, "invalid_request") from None
            # Bucket IPv6 addresses by /64 to avoid unlimited temporary address rotation.
            identity = ip.packed[:8]
            if self.command == "POST":
                self.post_request(identity)
            else:
                self.download(identity)
        except Problem as exc:
            self.json_response(exc.status, {"error": exc.code})
        except (ConnectionError, TimeoutError):
            return
        except Exception:
            self.json_response(503, {"error": "unavailable"})

    do_POST = do_HEAD = do_GET = guarded

    def post_request(self, ip):
        if self.path not in {BASE + a for a in ("status", "activate", "trial")}:
            raise Problem(404, "not_found")
        action = self.path[len(BASE):]
        limits = self.server.limits
        limits.consume(("post", ip), 72, 180)
        if action == "activate":
            limits.consume(("activate", ip), 16, 20)
        if self.headers.get_content_type() != "application/json":
            raise Problem(415, "invalid_request")
        length = self.headers.get("Content-Length", "")
        if not re.fullmatch("[1-9][0-9]{0,8}", length):
            raise Problem(400, "invalid_request")
        count = int(length)
        if count > MAX_BODY:
            raise Problem(413, "invalid_request")
        raw = self.rfile.read(count)
        if len(raw) != count:
            raise Problem(400, "invalid_request")
        try:
            payload = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
        except (ValueError, RecursionError):
            raise Problem(400, "invalid_request") from None
        if isinstance(payload, dict) and isinstance(payload.get("device"), str):
            who = payload["device"]
            if len(who) == 43:
                limits.consume((action, who), 10 if action == "activate" else 48,
                               10 if action == "activate" else 90)
        self.json_response(200, self.server.store.post(action, payload))

    def download(self, ip):
        if not self.path.startswith(BASE + "assets/"):
            raise Problem(404, "not_found")
        self.server.limits.consume(("download", ip), 512, 3000)
        self.server.store.authorize(self.headers.get("Authorization", ""))
        name = self.path[len(BASE + "assets/"):]
        if not re.fullmatch(r"[0-9a-f]{12}/[A-Za-z0-9][A-Za-z0-9_.-]{0,127}\.fmz", name):
            raise Problem(404, "not_found")
        root = self.server.assets
        path = root / name
        try:
            # The root is owned by the deployment user and read-only for this service.
            # Only the version subdirectory and a regular encrypted file may be served.
            if path.resolve(strict=True) != path or not path.is_file():
                raise Problem(404, "not_found")
            f = path.open("rb")
        except (OSError, RuntimeError):
            raise Problem(404, "not_found") from None
        with f:
            st = os.fstat(f.fileno())
            if not stat.S_ISREG(st.st_mode) or st.st_size <= 0:
                raise Problem(404, "not_found")
            size = st.st_size
            if self.server.accel:
                self.send_response(200)
                self.headers_common()
                self.send_header("X-Accel-Redirect", "/__feimo_zodiac/" + name)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            etag = '"%x-%x"' % (st.st_mtime_ns, size)
            value = self.headers.get("Range")
            if self.headers.get("If-Range", etag) != etag:
                value = None
            first, last = 0, size - 1
            if value is not None:
                try:
                    first, last = byte_range(value, size)
                except Problem:
                    self.send_response(416)
                    self.headers_common()
                    self.send_header("Content-Range", "bytes */%d" % size)
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
            remaining = last - first + 1
            f.seek(first)
            self.send_response(206 if value is not None else 200)
            self.headers_common()
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(remaining))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("ETag", etag)
            if value is not None:
                self.send_header("Content-Range", "bytes %d-%d/%d" % (first, last, size))
            self.end_headers()
            if self.command == "HEAD":
                return
            try:
                while remaining:
                    data = f.read(min(remaining, CHUNK))
                    if not data:
                        return
                    self.wfile.write(data)
                    remaining -= len(data)
            except OSError:
                return


class Server(ThreadingHTTPServer):
    request_queue_size = 64
    daemon_threads = True

    def __init__(self, store, assets, port, accel=False):
        self.store, self.accel = store, accel
        self.assets = assets.resolve(strict=True)
        if not self.assets.is_dir() or self.assets != assets.absolute():
            raise ValueError("asset directory")
        self.limits = Buckets()
        self.slots = threading.BoundedSemaphore(48)
        super().__init__(("127.0.0.1", port), Handler)

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            try:
                request.settimeout(1.0)
                request.sendall(b"HTTP/1.0 503 Service Unavailable\r\nConnection: close\r\n"
                                b"Content-Length: 0\r\n\r\n")
            finally:
                self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()

    def handle_error(self, request, client_address):
        # Do not put a request, its body, or its headers in the journal on disconnect.
        pass


def main():
    if os.name == "posix":
        os.umask(0o077)
    parser = argparse.ArgumentParser(description="FeiMo Zodiac license service")
    parser.add_argument("--state", type=Path, default=Path("/var/lib/feimo-zodiac"))
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("init", "public-key", "lookup"):
        sub.add_parser(name)
    issue = sub.add_parser("issue")
    issue.add_argument("--seats", type=int, default=1)
    issue.add_argument("--count", type=int, default=1)
    listing = sub.add_parser("list")
    listing.add_argument("--before", type=int)
    listing.add_argument("--limit", type=int, default=100)
    for name in ("show", "release", "revoke"):
        op = sub.add_parser(name)
        op.add_argument("id", type=int)
        if name == "release":
            op.add_argument("--binding")
    serve = sub.add_parser("serve")
    serve.add_argument("--port", type=int, default=18736)
    serve.add_argument("--assets", type=Path, default=Path("/srv/feimo-zodiac/assets"))
    serve.add_argument("--lease", type=int, default=LEASE)
    serve.add_argument("--accel", action="store_true",
                       help="Delegate file transfer to the matching internal nginx location.")
    args = parser.parse_args()
    cmd = args.command
    if cmd == "init":
        initialize(args.state)
    store = Store(args.state, getattr(args, "lease", LEASE))
    if cmd in ("init", "public-key"):
        sys.stdout.buffer.write(store.pem())
        return
    if cmd == "serve":
        if not 1024 <= args.port <= 65535:
            raise ValueError("port")
        with Server(store, args.assets, args.port, args.accel) as server:
            server.serve_forever()
        return
    if cmd == "issue":
        result = store.issue(args.seats, args.count)
    elif cmd == "list":
        result = store.records(limit=args.limit, before=args.before)
    elif cmd == "lookup":
        if not sys.stdin.isatty():
            raise ValueError("lookup requires an interactive terminal")
        result = store.records(lookup=getpass.getpass("Activation code: "))
    elif cmd == "show":
        result = store.records(number=args.id)
    else:
        result = store.manage(args.id, cmd == "revoke", getattr(args, "binding", None))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except Problem as exc:
        sys.exit(exc.code)
    except (ValueError, OSError, sqlite3.Error):
        sys.exit("Operation failed. Check the private state, permissions and arguments.")
