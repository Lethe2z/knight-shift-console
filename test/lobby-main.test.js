'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createLobiMain, sanitizeConfig, defaultIdentityLoader, parseIdentity, CONFIG_FILE, IDENTITY_FILE } = require('../src/main/chat/lobby-main');
const { generateIdentity, fingerprint, fpDisplay } = require('../src/main/chat/chat-identity');

const flush = () => new Promise((r) => setImmediate(r));

// Bellek ici kayit: disk yazmaz. Yazilan nesneler kopyalanir (JSON).
function memStore(initial = {}) {
  const files = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
  return {
    files,
    read(file, fallback) {
      return files.has(file) ? JSON.parse(JSON.stringify(files.get(file))) : fallback;
    },
    write(file, data) {
      files.set(file, JSON.parse(JSON.stringify(data)));
    },
    exists: (file) => files.has(file),
  };
}

// Baglanti sayaci: hicbir sunucu yok; kare gonderimi kaydedilir.
class CountWS {
  constructor(url, opts) {
    this.url = url;
    this.opts = opts;
    this.readyState = 0;
    this.handlers = {};
    this.sentRaw = [];
    CountWS.instances.push(this);
  }
  on(ev, fn) {
    (this.handlers[ev] = this.handlers[ev] || []).push(fn);
  }
  fire(ev, ...a) {
    for (const fn of this.handlers[ev] || []) fn(...a);
  }
  open() {
    this.readyState = 1;
    this.fire('open');
  }
  send(s) {
    if (this.readyState !== 1) throw new Error('kapali');
    this.sentRaw.push(JSON.parse(s));
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.fire('close', 1000, '');
  }
  terminate() {
    this.close();
  }
}
CountWS.instances = [];

function identityFixture() {
  const g = generateIdentity();
  return { ok: true, publicKey: g.publicKey, privateJwk: g.privateJwk, fp: fingerprint(g.publicKey) };
}

function setup(o = {}) {
  CountWS.instances.length = 0;
  const cfg = path.join('C:/sahte/lobi-veri', CONFIG_FILE);
  const store = o.store || memStore(o.files || (o.firstRun ? {} : { [cfg]: { v: 2, url: '', name: '', visible: false, shareRoom: false } }));
  const identity = o.identity || identityFixture();
  const events = [];
  const main = createLobiMain({
    dir: 'C:/sahte/lobi-veri',
    emit: (e) => events.push(e),
    store,
    identityLoader: () => identity,
    WebSocket: CountWS,
    roomAddress: o.roomAddress,
    allowConnect: o.allowConnect,
    onLegacyJoin: o.onLegacyJoin,
    // Test: zamanlayicilar sahte; gercek setTimeout surec canli tutup sonsuz yeniden denemeye yol acmasin.
    setTimer: () => 1,
    clearTimer: () => {},
  });
  const cfgFile = path.join('C:/sahte/lobi-veri', CONFIG_FILE);
  return { main, store, identity, events, cfgFile };
}

test('sanitizeConfig: bozuk ayar kapali sayilir, gecersiz alanlar sifirlanir', () => {
  assert.deepEqual(sanitizeConfig(null), { v: 2, url: '', name: '', visible: false, shareRoom: false });
  assert.deepEqual(
    sanitizeConfig({ url: 'ws://evil.example.com', name: 'a', visible: 'evet', shareRoom: true }),
    { v: 2, url: '', name: '', visible: false, shareRoom: true },
  );
  assert.deepEqual(
    sanitizeConfig({ url: 'https://lobi.example.dev/', name: 'Ayşe', visible: true }),
    { v: 2, url: 'wss://lobi.example.dev', name: 'Ayşe', visible: true, shareRoom: false },
  );
});

test('gorunur kapali kayitliysa hic baglanti acilmaz', () => {
  const env = setup();
  assert.equal(env.main.get().config.visible, false);
  assert.equal(env.main.get().state, 'off');
  assert.equal(CountWS.instances.length, 0);
});

test('visible kapaliyken url ve ad girilse de baglanti acilmaz', () => {
  const env = setup();
  assert.equal(env.main.setConfig({ url: 'wss://lobi.example.dev' }).ok, true);
  assert.equal(env.main.setConfig({ name: 'Ayşe' }).ok, true);
  assert.equal(env.main.setConfig({ shareRoom: true }).ok, true);
  assert.equal(CountWS.instances.length, 0);
  assert.equal(env.main.get().config.visible, false);
});

test('visible true: baglanir, ayar kalici yazilir', () => {
  const env = setup();
  env.main.setConfig({ url: 'wss://lobi.example.dev', name: 'Ayşe' });
  assert.equal(CountWS.instances.length, 0);
  assert.equal(env.main.setConfig({ visible: true }).ok, true);
  assert.equal(CountWS.instances.length, 1);
  assert.equal(CountWS.instances[0].url, 'wss://lobi.example.dev/lobi/ws');
  const saved = env.store.read(env.cfgFile, null);
  assert.deepEqual(saved, { v: 2, url: 'wss://lobi.example.dev', name: 'Ayşe', visible: true, shareRoom: false });
});

test('visible false: baglanti kapanir ve durum off olur', () => {
  const env = setup();
  env.main.setConfig({ url: 'wss://lobi.example.dev', name: 'Ayşe', visible: true });
  CountWS.instances[0].open();
  assert.equal(env.main.get().state, 'connecting');
  env.main.setConfig({ visible: false });
  assert.equal(env.main.get().state, 'off');
  assert.equal(env.main.get().config.visible, false);
});

test('baslangicta kayitli visible true ise otomatik baglanir', () => {
  const store = memStore({
    [path.join('C:/sahte/lobi-veri', CONFIG_FILE)]: { v: 1, url: 'wss://lobi.example.dev', name: 'Ayşe', visible: true, shareRoom: false },
  });
  const env = setup({ store });
  assert.equal(CountWS.instances.length, 1);
  assert.equal(env.main.get().state, 'connecting');
});

test('gecersiz ayar tum degisikligi reddeder ve kaydetmez', () => {
  const env = setup();
  env.main.setConfig({ name: 'Ayşe' });
  const before = env.store.read(env.cfgFile, null);
  assert.equal(env.main.setConfig({ url: 'ws://uzak.example.com', visible: true }).ok, false);
  assert.equal(env.main.setConfig({ visible: 'evet' }).ok, false);
  assert.equal(env.main.setConfig({ shareRoom: 1 }).ok, false);
  assert.equal(env.main.setConfig(null).ok, false);
  assert.deepEqual(env.store.read(env.cfgFile, null), before);
  assert.equal(CountWS.instances.length, 0);
});

test('get: ozel anahtar ve kimlik disari cikmaz; kimlik alanlari var', () => {
  const env = setup();
  const g = env.main.get();
  const text = JSON.stringify(g);
  assert.ok(!text.includes(env.identity.privateJwk.d), 'ozel anahtar sizmamali');
  assert.equal(g.identity.fp, env.identity.fp);
  assert.equal(g.identity.publicKey, env.identity.publicKey);
  assert.equal(g.admin, false);
  assert.deepEqual(g.users, []);
  assert.deepEqual(g.history, []);
});

test('me: parmak izi gosterim bicimi ve genel anahtar; ozel anahtar yok', () => {
  const env = setup();
  const m = env.main.me();
  assert.equal(m.ok, true);
  assert.equal(m.fp, env.identity.fp);
  assert.equal(m.display, fpDisplay(env.identity.fp));
  assert.equal(m.publicKey, env.identity.publicKey);
  assert.ok(!JSON.stringify(m).includes(env.identity.privateJwk.d));
});

test('shareRoom acikken hello oda adresini tasir; kapaliyken tasimaz', async () => {
  let addr = 'https://deneme-1.trycloudflare.com';
  const env = setup({ roomAddress: async () => addr });
  env.main.setConfig({ url: 'wss://lobi.example.dev', name: 'Ayşe', visible: true });
  const ws = CountWS.instances[0];
  ws.open();
  await flush();
  assert.equal(ws.sentRaw.find((f) => f.t === 'hello').room, undefined);

  env.main.setConfig({ shareRoom: true });
  // Paylasim degisince yeniden baglanilir.
  const ws2 = CountWS.instances[CountWS.instances.length - 1];
  assert.notEqual(ws2, ws);
  ws2.open();
  await flush();
  assert.equal(ws2.sentRaw.find((f) => f.t === 'hello').room, 'https://deneme-1.trycloudflare.com');
});

test('kimlik dosyasi bicimi chat-identity ile uyumlu; bozuksa yeniden uretilmez', () => {
  const dir = path.join(__dirname, 'olmayan-lobi-klasoru');
  const store = memStore();
  const id = defaultIdentityLoader(dir, store);
  assert.equal(id.ok, true);
  const file = path.join(dir, IDENTITY_FILE);
  const raw = store.read(file, null);
  assert.deepEqual(Object.keys(raw).sort(), ['privateJwk', 'publicKey']);
  assert.deepEqual(Object.keys(raw.privateJwk).sort(), ['crv', 'd', 'kty', 'x']);
  assert.equal(id.fp, fingerprint(raw.publicKey));
  // Ayni dosya ikinci kez okunur, degismez.
  const again = defaultIdentityLoader(dir, store);
  assert.equal(again.publicKey, id.publicKey);

  const bad = memStore({ [file]: { publicKey: 'kisa', privateJwk: {} } });
  assert.equal(parseIdentity(bad.read(file, null)), null);
});

test('kimlik bozukken Lobi kapali: islemler hata doner, yapilandirma kaydedilmez', () => {
  const env = setup({ firstRun: true, identity: { ok: false, error: 'Kimlik dosyası bozuk' } });
  assert.equal(env.main.get().state, 'off');
  assert.equal(env.main.setConfig({ name: 'Ayşe' }).ok, false);
  assert.equal(env.store.read(env.cfgFile, null), null);
  assert.equal(env.main.send('x').ok, false);
  assert.equal(env.main.me().ok, false);
});

test('send/kick/ban/unban baglanti yokken reddedilir; shutdown guvenli', () => {
  const env = setup();
  assert.equal(env.main.send('merhaba').ok, false);
  assert.equal(env.main.kick('0123456789abcdef').ok, false);
  assert.equal(env.main.ban('0123456789abcdef').ok, false);
  assert.equal(env.main.unban('0123456789abcdef').ok, false);
  assert.equal(env.main.shutdown().ok, true);
  assert.equal(env.main.setConfig({ visible: true }).ok, true);
  assert.equal(CountWS.instances.length, 0, 'kapatildiktan sonra yeni baglanti acilmamali');
});

test('olaylar disaridan verilen emit fonksiyonuna iletilir', async () => {
  const env = setup();
  env.main.setConfig({ url: 'wss://lobi.example.dev', name: 'Ayşe', visible: true });
  CountWS.instances[0].open();
  await flush();
  assert.ok(env.events.some((e) => e.type === 'state' && e.state === 'connecting'));
});

test('banlist: baglanti yokken reddedilir; get() bans alanini bos liste olarak verir', () => {
  const env = setup();
  const g = env.main.get();
  assert.deepEqual(g.bans, []);
  assert.equal(env.main.banlist().ok, false);
});

test('banlist: kimlik yoksa hata doner (need), get().bans bos', () => {
  const bad = { ok: false, error: 'Kimlik dosyası bozuk; Lobi kullanılamıyor' };
  const main = createLobiMain({
    dir: 'C:/sahte/lobi-veri',
    emit: () => {},
    store: memStore(),
    identityLoader: () => bad,
    WebSocket: CountWS,
    setTimer: () => 1,
    clearTimer: () => {},
  });
  assert.deepEqual(main.banlist(), { ok: false, error: bad.error });
  assert.deepEqual(main.get().bans, []);
});

test('banlist: karsilama (welcome) gelmeden kare gonderilmez', async () => {
  const env = setup();
  env.main.setConfig({ url: 'wss://lobi.example.dev', name: 'Ayşe', visible: true });
  CountWS.instances[0].open();
  await flush();
  const r = env.main.banlist();
  assert.equal(r.ok, false);
  assert.equal(CountWS.instances[0].sentRaw.filter((f) => f.t === 'cmd').length, 0);
});

test('ilk acilis: hazir takma adla ortak genel odaya baglanir; ad kalicidir', () => {
  const env = setup({ firstRun: true });
  assert.equal(CountWS.instances.length, 1);
  assert.equal(CountWS.instances[0].url, 'wss://lobi.lobi.workers.dev/lobi/ws');
  const { name, visible, shareRoom } = env.main.get().config;
  assert.match(name, /^Şövalye-\d{4}$/);
  assert.deepEqual([visible, shareRoom], [true, false]);
  assert.equal(setup({ store: env.store }).main.get().config.name, name);
});

test('ilk acilis: cevrimici karari verilmeden baglanmaz, verilince baglanir', () => {
  let ok = false;
  const env = setup({ firstRun: true, allowConnect: () => ok });
  assert.equal(CountWS.instances.length, 0);
  ok = true;
  env.main.refresh();
  assert.equal(CountWS.instances.length, 1);
});

test('eski surumde odaya katilmis ama gizli kalmis kullanici bir kez duzeltilir; sonraki gizli secimi korunur', () => {
  const file = path.join('C:/sahte/lobi-veri', CONFIG_FILE);
  const store = memStore({ [file]: { v: 1, url: '', name: 'Ayşe', visible: true, shareRoom: false } });
  let presence = 'hidden', calls = 0;
  const o = { store, allowConnect: () => presence === 'friends', onLegacyJoin: () => { calls++; presence = 'friends'; } };
  setup(o);
  assert.equal(CountWS.instances.length, 1);
  presence = 'hidden';
  setup(o);
  assert.deepEqual([calls, CountWS.instances.length], [1, 0]);
});

test('eski surumde odayi kapatmis kullanici kapali kalir', () => {
  const file = path.join('C:/sahte/lobi-veri', CONFIG_FILE);
  let calls = 0;
  setup({ store: memStore({ [file]: { v: 1, url: '', name: 'Ayşe', visible: false, shareRoom: false } }), onLegacyJoin: () => calls++ });
  assert.deepEqual([calls, CountWS.instances.length], [0, 0]);
});
