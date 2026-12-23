'use strict';
// Ajan kotaları (ana süreç). Araçların kendi kota sorgusu çalışır: hiçbirinde modele mesaj gitmez, token harcanmaz.
// Gizlilik: hesap kimliği, e-posta ve ham çıktı arayüze geçmez; yalnız kota-utils'in süzdüğü sayılar geçer.
const os = require('os');
const K = require('../shared/quota-utils');

const IDS = ['claude', 'gemini', 'gpt'];
const TIMEOUT = 25000, MAX = 512 * 1024;
const FRESH = 60 * 1000, MANUAL = 5 * 1000, EVERY = 5 * 60 * 1000;

// spawn(bin, args, cwd) -> child (stdin/stdout). talk: satır satır JSON konuşması; onMsg sonuç döndürünce biter.
function talk(spawn, bin, args, first, onMsg, timeout) {
  return new Promise((resolve) => {
    let child, buf = '', done = false, timer = null;
    const end = (v) => {
      if (done) return;
      done = true; clearTimeout(timer);
      try { child.stdin.end(); } catch (e) { /* kapanmış */ }
      const t = setTimeout(() => { try { child.kill(); } catch (e) { /* bitmiş */ } }, 1500);
      if (t.unref) t.unref();
      resolve(v);
    };
    try { child = spawn(bin, args, os.tmpdir()); } catch (e) { resolve(null); return; }
    const send = (o) => { try { child.stdin.write(JSON.stringify(o) + '\n'); } catch (e) { end(null); } };
    timer = setTimeout(() => end(null), timeout || TIMEOUT);
    child.on('error', () => end(null));
    child.on('close', () => { // son satır satır sonu olmadan gelmiş olabilir
      let r; try { r = onMsg(JSON.parse(buf), () => {}); } catch (e) { /* yarım çıktı */ }
      end(r === undefined ? null : r);
    });
    if (child.stdin.on) child.stdin.on('error', () => {});
    if (child.stderr) child.stderr.on('data', () => {});
    child.stdout.on('data', (d) => {
      buf += d;
      if (buf.length > MAX) { end(null); return; }
      for (let i; !done && (i = buf.indexOf('\n')) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let m; try { m = JSON.parse(line); } catch (e) { continue; }
        const r = onMsg(m, send);
        if (r !== undefined) end(r);
      }
    });
    if (first) send(first);
  });
}

const READ = {
  // Yalnız kontrol istekleri: kullanıcı mesajı gönderilmez. Ayar/eklenti/kanca yüklenmez, oturum kaydı bırakılmaz.
  claude: (spawn, bin, t) => talk(spawn, bin,
    ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--strict-mcp-config', '--setting-sources', ''],
    { type: 'control_request', request_id: 'k1', request: { subtype: 'initialize' } },
    (m, send) => {
      const r = m && m.type === 'control_response' ? m.response : null;
      if (!r) return undefined;
      if (r.subtype !== 'success') return null;
      if (r.request_id === 'k1') { send({ type: 'control_request', request_id: 'k2', request: { subtype: 'get_usage', skip_behaviors: true } }); return undefined; }
      return r.request_id === 'k2' ? K.parseClaude(r.response) : undefined;
    }, t),
  gemini: (spawn, bin, t) => talk(spawn, bin, ['usage', '--json'], null, (m) => (m && m.command ? K.parseAgy(m) : undefined), t),
  gpt: (spawn, bin, t) => talk(spawn, bin, ['app-server'],
    { id: 1, method: 'initialize', params: { clientInfo: { name: 'dual-console', title: 'Knight Shift', version: '1' } } },
    (m, send) => {
      if (m.id === 1) { if (m.error) return null; send({ method: 'initialized' }); send({ id: 2, method: 'account/rateLimits/read' }); return undefined; }
      return m.id === 2 ? K.parseCodex(m.result) : undefined;
    }, t),
};

// o: { spawn, binOf(id) -> Promise<yol|null>, send(durum), fake?, now?, timeout? }
function createQuota(o) {
  const now = o.now || Date.now;
  const st = {};
  const running = {};
  const again = {};
  for (const id of IDS) st[id] = { state: 'wait', windows: null, note: '', at: 0 };
  const list = () => JSON.parse(JSON.stringify(st));
  const push = () => o.send(list());

  async function read(id) {
    if (o.fake) return o.fake[id] || { missing: true };
    const bin = await o.binOf(id);
    if (!bin) return { missing: true };
    return READ[id](o.spawn, bin, o.timeout);
  }
  function refresh(id, manual) {
    if (!IDS.includes(id)) return Promise.resolve();
    if (running[id]) return running[id];
    if (now() - st[id].at < (manual ? MANUAL : FRESH)) return Promise.resolve();
    st[id] = { ...st[id], busy: true }; push();
    running[id] = read(id).catch(() => null).then((r) => {
      const at = now();
      // Okunamazsa son bilinen sayılar kalır, durum 'error' olur (arayüz eskidiğini yazar).
      if (r && r.windows) st[id] = { state: 'ok', windows: r.windows, note: r.note || '', at, good: at };
      else if (r && r.missing) st[id] = { state: 'missing', windows: null, note: '', at };
      else st[id] = { ...st[id], busy: false, state: 'error', at };
      delete running[id]; push();
    });
    return running[id];
  }
  // Sırayla: aynı anda üç süreç açılmasın.
  async function refreshAll(manual) { for (const id of IDS) await refresh(id, manual); return list(); }
  // Ajan işi bitince: birkaç saniye sonra yenile; art arda işlerde bekleyen tek istek yeter.
  function touch(id) {
    if (!IDS.includes(id) || again[id]) return;
    const wait = Math.max(3000, FRESH - (now() - st[id].at) + 50);
    again[id] = setTimeout(() => { again[id] = null; refresh(id, false); }, wait);
    if (again[id].unref) again[id].unref();
  }
  let every = null;
  function start(visible) {
    if (every) return;
    refreshAll(false);
    every = setInterval(() => { if (!visible || visible()) refreshAll(false); }, EVERY);
    if (every.unref) every.unref();
  }
  function stop() { clearInterval(every); every = null; for (const id of IDS) clearTimeout(again[id]); }
  return { list, refresh, refreshAll, touch, start, stop };
}
module.exports = { createQuota, talk, IDS };
