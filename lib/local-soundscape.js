'use strict';

const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { createHash } = require('node:crypto');

const scheme = 'feimo-soundscape';
const origin = scheme + '://local';
const MIME = {
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json'
};
const PUBLIC_SITE = 'https://noises.online/';
const links = new Set(['https://noises.online', 'https://mynoise.net', 'https://stephanepigeon.com']);

function publicLink(value, shareOnly = false) {
  if (typeof value !== 'string' || value.length > 8200) return null;
  try {
    const url = new URL(value);
    if (!links.has(url.origin) || url.username || url.password) return null;
    if (shareOnly && (url.origin + url.pathname !== PUBLIC_SITE || !url.searchParams.has('soundscape'))) return null;
    return url.href;
  } catch { return null; }
}

function inside(root, file) {
  const relative = path.relative(root, file);
  return Boolean(relative) && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

async function localFile(root, relative) {
  const file = await fs.realpath(path.join(root, relative));
  if (!inside(root, file)) throw new Error('声景文件不在所选目录内');
  return file;
}

function replace(source, from, to) {
  if (!source.includes(from)) throw new Error('当前目录中的声景界面版本与 FeiMo助手不兼容');
  return source.replace(from, to);
}

function embedScript(source, bridge, hasTerrainWorker) {
  source = replace(source, 'syncSourcesFromSelection(); prefetchSelectedSounds();', 'syncSourcesFromSelection();');
  source = replace(source, 'state.master.connect(state.context.destination);', 'state.master.connect(feimoGate()).connect(state.context.destination);');
  source = replace(source, 'await decodeSourceFile(source.id);', `await feimoDecode(source.id, record);
    if (!buffer || state.audio.get(source.id) !== record) return null;`);
  source = replace(source, 'state.audio.delete(source.id); refreshSourceLabel(source.id); console.error(error); toast(`${source.name} could not be loaded.`);', `if (state.audio.get(source.id) !== record) return null;
    state.audio.set(source.id, { failed: true }); refreshSourceLabel(source.id);
    toast(\`无法读取本地音源：\${source.name}\`);`);
  source = replace(source, 'const unit = Math.min(rect.width, rect.height);\n  const dx =', 'const unit = Math.max(1, Math.min(rect.width, rect.height));\n  const dx =');
  source = replace(source, 'const unit = Math.min(rect.width, rect.height);\n  const audibleDistance', 'const unit = Math.max(1, Math.min(rect.width, rect.height));\n  const audibleDistance');
  source = replace(source, 'if (!node || node.loading) continue;', 'if (!node || node.loading || node.failed) continue;');
  source = replace(source, 'if (node && !node.loading) ensureSegmentPlayback', 'if (node && !node.loading && !node.failed) ensureSegmentPlayback');
  source = replace(source, 'if (!node || node.loading) return;', 'if (!node || node.loading || node.failed) return;');
  if (!hasTerrainWorker) source = replace(source, 'terrainWorkerUnavailable: false', 'terrainWorkerUnavailable: true');
  const initialize = 'applyTheme(); applyFocus(document.documentElement';
  return replace(source, initialize, bridge + '\n' + initialize) + '\nfeimoReady();\n';
}

class LocalSoundscapeFiles {
  constructor({ directory, bridge, style }) {
    Object.assign(this, { directory, bridge, style });
  }

  async mount(directory = this.directory) {
    if (this.root) return;
    if (!directory) throw new Error('请选择你的 noises-local 素材目录');
    const folder = await fs.realpath(directory);
    const root = await fs.access(path.join(folder, 'index.html')).then(() => folder, () => fs.realpath(path.join(folder, 'mirror')));
    const read = async name => fs.readFile(await localFile(root, name), 'utf8');
    let [html, script] = await Promise.all([read('index.html'), read('js/app.js'), localFile(root, 'css/app.css')]);
    script = script.replaceAll('\r\n', '\n');
    const library = script.match(/const SOUND_LIBRARY = \[([\s\S]*?)\]\.map\(/)?.[1] || '';
    const ids = [...library.matchAll(/\["([a-z]{2})",/g)].map(match => match[1]);
    if (ids.length === 0 || !html.includes('id="terrainCanvas"')) throw new Error('请选择包含完整声景和地图的素材目录');
    const hasAudio = async id => {
      try { return (await fs.stat(await localFile(root, 'assets/audio/' + id + '.ogg'))).isFile(); }
      catch { return false; }
    };
    if ((await Promise.all(ids.map(hasAudio))).includes(false)) throw new Error('所选目录缺少本地音源，请选用完整的素材目录');
    const hasWorker = await localFile(root, 'js/terrain-worker.js').then(() => true, () => false);
    script = embedScript(script, this.bridge, hasWorker);
    const theme = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    if (!theme) throw new Error('无法读取声景界面的主题设置');
    html = replace(html, `<script>${theme}</script>`, '<script src="/_feimo/theme.js"></script>');
    html = replace(html, '</head>', '<link rel="stylesheet" href="/_feimo/embed.css"></head>');
    this.documents = new Map([
      ['/index.html', [html, 'text/html; charset=utf-8']],
      ['/js/app.js', [script, MIME['.js']]],
      ['/_feimo/theme.js', [theme, MIME['.js']]],
      ['/_feimo/embed.css', [this.style, MIME['.css']]]
    ]);
    const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1]?.replaceAll('\r\n', '\n');
    const hash = ld ? ` 'sha256-${createHash('sha256').update(ld).digest('base64')}'` : '';
    this.csp = `default-src 'none'; script-src 'self'${hash}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self'; form-action 'none'; base-uri 'none'`;
    this.root = root;
  }

  async respond(request) {
    const url = new URL(request.url);
    if (!this.root || url.host !== 'local' || request.method !== 'GET') return new Response(null, { status: 404 });
    const pathname = url.pathname === '/' ? '/index.html' : url.pathname;
    const headers = { 'Content-Security-Policy': this.csp, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (this.documents.has(pathname)) {
      const [body, type] = this.documents.get(pathname);
      return new Response(body, { headers: { ...headers, 'Content-Type': type } });
    }
    const type = MIME[path.extname(pathname)];
    if (!type || !/^\/(?:assets\/|css\/|fontawesome\/|js\/|favicon\.|apple-touch-icon\.|site\.webmanifest$)/.test(pathname) ||
        !/^\/[a-z0-9_.\/-]+$/i.test(pathname)) return new Response(null, { status: 404 });
    try {
      const file = await localFile(this.root, pathname.slice(1));
      const stat = await fs.stat(file);
      if (stat.isFile()) return new Response(Readable.toWeb(createReadStream(file)), {
        headers: { ...headers, 'Content-Type': type, 'Content-Length': String(stat.size) }
      });
    } catch { /* The configured folder may have been moved or a file removed. */ }
    return new Response(null, { status: 404 });
  }
}

class LocalSoundscape {
  constructor(onChange) {
    this.onChange = onChange;
    this.state = { playing: false, loading: false, pausedForVoice: false };
    this.holds = new Set();
    this.revision = 0;
    this.waiters = new Set();
  }

  view() { return { ...this.state }; }

  attach(sender, frame) {
    if (this.owner && !this.owner.sender.isDestroyed() && this.owner.sender !== sender) return null;
    if (!this.owner || this.owner.sender !== sender) {
      sender.once('destroyed', () => this.detach(sender));
      sender.once('render-process-gone', () => this.detach(sender));
    }
    this.owner = { sender, frame };
    return { revision: this.revision, pausedForVoice: this.state.pausedForVoice };
  }

  detach(sender, frame) {
    if (this.owner?.sender !== sender || (frame && this.owner.frame !== frame)) return;
    this.owner = null;
    this.finishWaiters();
    this.reportState(false, false);
  }

  reportState(playing, loading) {
    if (playing === this.state.playing && loading === this.state.loading) return;
    Object.assign(this.state, { playing, loading });
    this.onChange(this.view());
  }

  report(sender, frame, value) {
    if (this.owner?.sender !== sender || this.owner.frame !== frame || value?.revision !== this.revision) return;
    if (this.state.pausedForVoice && value.isolated === true) this.finishWaiters();
    this.reportState(value.playing === true, value.loading === true);
  }

  send(patch) {
    const owner = this.owner;
    if (!owner) return;
    if (owner.sender.isDestroyed()) { this.detach(owner.sender); return; }
    owner.sender.send('soundscape:control', { frame: owner.frame, revision: this.revision, ...patch });
  }

  command(value) {
    if (value?.playing === false) {
      this.revision++;
      this.reportState(false, false);
      this.send({ playing: false, pausedForVoice: this.state.pausedForVoice });
    }
    return this.view();
  }

  suspendForVoice(source = 'dictation') {
    this.holds.add(source);
    const first = !this.state.pausedForVoice;
    this.state.pausedForVoice = true;
    if (first) this.revision++;
    if (!this.owner) return Promise.resolve();
    const task = new Promise((resolve, reject) => {
      const waiter = { resolve };
      waiter.timer = setTimeout(() => {
        this.waiters.delete(waiter);
        const error = new Error('白噪音未确认暂停，请关闭白噪音后重试语音');
        error.captureUnsafe = true;
        reject(error);
      }, 2000);
      this.waiters.add(waiter);
    });
    this.send({ pausedForVoice: true });
    if (first) this.onChange(this.view());
    return task;
  }

  resumeAfterVoice(source = 'dictation') {
    this.holds.delete(source);
    if (this.holds.size || !this.state.pausedForVoice) return;
    this.state.pausedForVoice = false;
    this.revision++;
    this.finishWaiters();
    this.send({ pausedForVoice: false });
    this.onChange(this.view());
  }

  finishWaiters() {
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve();
    }
    this.waiters.clear();
  }
}

module.exports = { scheme, origin, publicLink, LocalSoundscapeFiles, LocalSoundscape };
