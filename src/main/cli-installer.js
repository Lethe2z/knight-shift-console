'use strict';
// Eksik ajan CLI'larını uygulama içinden indirir ve kurar. Yalnız üreticilerin resmî adresleri kullanılır;
// indirilen dosya, üreticinin yayımladığı özetle karşılaştırılır. Kurulum ancak kullanıcı "Kur" deyince başlar.
const { tr } = require('../shared/i18n');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { pipeline } = require('stream/promises');
const { IS_WIN } = require('./os-utils');

const REQUEST_TIMEOUT_MS = 20 * 1000;
const STALL_TIMEOUT_MS = 60 * 1000; // bu kadar süre hiç veri gelmezse indirme bırakılır
const INSTALL_TIMEOUT_MS = 10 * 60 * 1000;
const CLAUDE_BASE = 'https://downloads.claude.ai/claude-code-releases';
const AGY_MANIFESTS = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/';
const AGY_PREFIX = 'https://storage.googleapis.com/antigravity-public/';
const CODEX_API = 'https://api.github.com/repos/openai/codex/releases/latest';
const CODEX_PREFIX = 'https://github.com/openai/codex/releases/download/';
// Üreticilerin bu bilgisayar için kullandığı adlar. Listede olmayan sistemde indirme "bilgi okunamadı" der.
const NAMES = {
  'win32-x64': { claude: 'win32-x64', agy: 'windows_amd64', codex: 'x86_64-pc-windows-msvc' },
  'darwin-arm64': { claude: 'darwin-arm64', agy: 'darwin_arm64', codex: 'aarch64-apple-darwin' },
  'darwin-x64': { claude: 'darwin-x64', agy: 'darwin_amd64', codex: 'x86_64-apple-darwin' },
  'linux-x64': { claude: 'linux-x64', agy: 'linux_amd64', codex: 'x86_64-unknown-linux-musl' },
}[`${process.platform}-${process.arch}`] || {};
const EXE = IS_WIN ? '.exe' : '';
const TAR = IS_WIN ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

// CLI'ların kurulduğu yerler. Kurulumdan sonra PATH yenilenmeden de bulunabilsinler diye main.js buralara da bakar.
function installPaths(userData) {
  const localBin = path.join(os.homedir(), '.local', 'bin');
  const agyDir = IS_WIN ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'agy', 'bin') : localBin;
  return {
    claude: path.join(localBin, 'claude' + EXE),
    gemini: path.join(agyDir, 'agy' + EXE),
    gpt: path.join(userData, 'cli', 'codex', 'bin', 'codex' + EXE),
  };
}

function checked(source, prefix) {
  const length = { sha256: 64, sha512: 128 }[source.algorithm];
  if (!String(source.url).startsWith(prefix) || !new RegExp(`^[0-9a-f]{${length}}$`).test(source.digest)) throw new Error(tr('Resmî sürüm bilgisi okunamadı.'));
  return source;
}

// Her sağlayıcı: find -> { url, algorithm, digest }, install(indirilen dosya, hedef exe, çalıştırıcı).
const SOURCES = {
  claude: {
    file: 'claude' + EXE,
    async find(get) {
      const version = (await (await get(CLAUDE_BASE + '/latest')).text()).trim();
      if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(tr('Resmî sürüm bilgisi okunamadı.'));
      const manifest = await (await get(`${CLAUDE_BASE}/${version}/manifest.json`)).json();
      return checked({ url: `${CLAUDE_BASE}/${version}/${NAMES.claude}/claude${EXE}`, algorithm: 'sha256', digest: manifest.platforms[NAMES.claude].checksum }, CLAUDE_BASE);
    },
    install(file, target, run) {
      fs.chmodSync(file, 0o755);
      return run(file, ['install', 'latest']);
    },
  },
  gemini: {
    file: IS_WIN ? 'agy.exe' : 'agy.tar.gz',
    async find(get) {
      const manifest = await (await get(`${AGY_MANIFESTS}${NAMES.agy}.json`)).json();
      return checked({ url: manifest.url, algorithm: 'sha512', digest: String(manifest.sha512).toLowerCase() }, AGY_PREFIX);
    },
    async install(file, target, run) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (!IS_WIN) await run(TAR, ['-xzf', file, '-C', path.dirname(file), 'antigravity']);
      fs.copyFileSync(IS_WIN ? file : path.join(path.dirname(file), 'antigravity'), target);
      await run(target, ['install']).catch(() => {}); // PATH ayarı; resmî kurulum da bu adımın hatasını yok sayar
    },
  },
  gpt: {
    file: 'codex.tar.gz',
    async find(get) {
      const release = await (await get(CODEX_API)).json();
      const asset = release.assets.find((a) => a.name === `codex-package-${NAMES.codex}.tar.gz`);
      return checked({ url: asset.browser_download_url, algorithm: 'sha256', digest: String(asset.digest).replace('sha256:', '') }, CODEX_PREFIX);
    },
    async install(file, target, run) {
      const root = path.dirname(path.dirname(target));
      fs.rmSync(root, { recursive: true, force: true });
      fs.mkdirSync(root, { recursive: true });
      await run(TAR, ['-xf', file, '-C', root]);
    },
  },
};

const runFile = (file, args) => promisify(execFile)(file, args, { windowsHide: true, timeout: INSTALL_TIMEOUT_MS, cwd: os.homedir() });

function createCliInstaller({ fetch, send, onInstalled, dir, targets, sources = SOURCES, run = runFile }) {
  const states = {}; // id -> { phase: 'downloading' | 'ready' | 'installing' | 'done' | 'error', percent, error }
  const downloads = {}; // id -> AbortController
  const fileOf = (id) => path.join(dir, id, sources[id].file);
  fs.rmSync(dir, { recursive: true, force: true }); // önceki açılıştan kalan yarım indirmeler

  function set(id, state) {
    if (state) states[id] = state;
    else delete states[id];
    send(states);
  }

  async function get(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res;
  }

  async function save(id, source, controller) {
    const res = await fetch(source.url, { signal: controller.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = Number(res.headers.get('content-length'));
    const hash = crypto.createHash(source.algorithm);
    let received = 0;
    let stall;
    const watch = () => { clearTimeout(stall); stall = setTimeout(() => controller.abort(new Error(tr('Bağlantı koptu.'))), STALL_TIMEOUT_MS); };
    async function* measured() {
      for await (const chunk of res.body) {
        watch();
        hash.update(chunk);
        received += chunk.length;
        const percent = total ? Math.floor((received / total) * 100) : 0;
        if (percent !== states[id].percent) set(id, { phase: 'downloading', percent });
        yield chunk;
      }
    }
    fs.mkdirSync(path.dirname(fileOf(id)), { recursive: true });
    watch();
    try {
      await pipeline(measured(), fs.createWriteStream(fileOf(id)), { signal: controller.signal });
    } finally {
      clearTimeout(stall);
    }
    if (hash.digest('hex') !== source.digest) throw new Error(tr('İndirilen dosya doğrulanamadı.'));
  }

  function clean(id) { fs.rmSync(path.dirname(fileOf(id)), { recursive: true, force: true }); }

  async function download(id) {
    if (!Object.hasOwn(sources, id) || (states[id] && !['done', 'error'].includes(states[id].phase))) return;
    const controller = new AbortController();
    downloads[id] = controller;
    set(id, { phase: 'downloading', percent: 0 });
    try {
      await save(id, await sources[id].find(get), controller);
      set(id, { phase: 'ready' });
    } catch (e) {
      clean(id);
      const reason = controller.signal.reason;
      set(id, reason === 'cancel' ? null : { phase: 'error', error: (reason || e).message });
    } finally {
      delete downloads[id];
    }
  }

  // İndirme sürüyorsa durdurur; inmiş ya da bitmiş işin kaydını kaldırır.
  function dismiss(id) {
    if (downloads[id]) { downloads[id].abort('cancel'); return; }
    if (!states[id] || states[id].phase === 'installing') return;
    clean(id);
    set(id, null);
  }

  async function install(id) {
    if (!states[id] || states[id].phase !== 'ready') return;
    set(id, { phase: 'installing' });
    try {
      await sources[id].install(fileOf(id), targets[id], run);
      if (!fs.existsSync(targets[id])) throw new Error(tr('Kurulan program bulunamadı.'));
      await onInstalled();
      set(id, { phase: 'done' });
    } catch (e) {
      set(id, { phase: 'error', error: String(e.message).split(/\r?\n/)[0].slice(0, 200) });
    }
    clean(id);
  }

  return { states: () => states, download, dismiss, install };
}

module.exports = { createCliInstaller, installPaths, SOURCES, NAMES };
