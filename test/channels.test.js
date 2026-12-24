'use strict';
// Özel kanallar uçtan uca: gerçek sunucu mantığı (lobby-server) + gerçek istemci, sahte WebSocket ile.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const { createLobiClient } = require('../src/main/chat/lobby-client');
const { passwordProof } = require('../src/main/chat/channel-client');
const { generateIdentity, fingerprint } = require('../src/main/chat/chat-identity');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function world(saved) {
  const core = await import(pathToFileURL(path.join(__dirname, '..', 'lobby-server', 'lobby-core.js')).href);
  const clock = { t: Date.now() };
  const disk = { json: saved || null };
  const room = new core.LobbyRoom({ now: () => clock.t, channels: disk.json, persistChannels: (j) => { disk.json = j; } });
  const sockets = new Map();
  let seq = 0;
  let wire = '';
  const go = (acts) => {
    for (const a of acts) {
      const ws = sockets.get(a.to !== undefined ? a.to : a.close);
      if (!ws) continue;
      if (a.close !== undefined) ws.close();
      else if (ws.readyState === 1) ws.fire('message', JSON.stringify(a.frame));
    }
  };
  class FakeWS {
    constructor() {
      this.id = 'c' + (++seq);
      this.readyState = 0;
      this.h = {};
      sockets.set(this.id, this);
      setImmediate(async () => { this.readyState = 1; go(await room.join(this.id, { ipHash: String(seq).padStart(64, '0') })); this.fire('open'); });
    }
    on(ev, fn) { this.h[ev] = fn; }
    fire(ev, x) { if (this.h[ev]) this.h[ev](x); }
    send(s) { wire += s; room.onFrame(this.id, s).then(go); }
    close() { if (this.readyState === 3) return; this.readyState = 3; go(room.onClose(this.id)); this.fire('close'); }
    terminate() { this.close(); }
  }
  async function person(name, id = generateIdentity()) {
    const events = [];
    const c = createLobiClient({ identity: id, WebSocket: FakeWS, now: () => clock.t, emit: (e) => events.push(e), setTimer: () => 1, clearTimer() {} });
    c.configure({ url: 'wss://oda.example.dev', name });
    c.connect();
    await wait(60);
    assert.equal(c.state().state, 'online');
    return { c, id, events, fp: fingerprint(id.publicKey), run: c.channel, list: () => c.state().channels.list, invites: () => c.state().channels.invites, ch: (k) => c.state().channels.list.find((x) => x.id === k) };
  }
  const later = (ms) => { clock.t += ms; go(room.tick(clock.t)); };
  return { room, disk, person, later, wire: () => wire };
}

test('kanal kurulur; davet edilen ✓ deyince genel odadaki adıyla, şifresiz girer', async () => {
  const w = await world();
  const ali = await w.person('Ali');
  const veli = await w.person('Veli');
  assert.equal((await ali.run('create', '#Bizimkiler', 'gizli söz')).ok, true);
  assert.equal(ali.ch('bizimkiler').owner, true);
  assert.equal(ali.ch('bizimkiler').locked, true);
  assert.equal((await ali.run('invite', 'bizimkiler', veli.fp)).ok, true);
  assert.deepEqual(veli.invites().map((i) => [i.name, i.from]), [['Bizimkiler', 'Ali']]);
  assert.equal((await veli.run('accept', 'bizimkiler')).ok, true);
  assert.deepEqual(veli.invites(), []);
  assert.deepEqual(ali.ch('bizimkiler').users.map((u) => u.name).sort(), ['Ali', 'Veli']);
  await veli.run('msg', 'bizimkiler', 'geldim');
  const got = ali.events.find((e) => e.type === 'channel-msg');
  assert.equal(got.msg.text, 'geldim');
  assert.equal(got.msg.name, 'Veli');
  assert.ok(!ali.events.some((e) => e.type === 'chat'), 'genel odaya sızmaz');
  assert.ok(!w.wire().includes('gizli söz'), 'şifrenin kendisi gönderilmez');
  assert.ok(!w.disk.json.includes('geldim'), 'mesaj diske yazılmaz');
});

test('davet reddedilince sahibi öğrenir; hemen yeniden davet edemez; davetsiz kabul olmaz', async () => {
  const w = await world();
  const ali = await w.person('Ali');
  const veli = await w.person('Veli');
  await ali.run('create', 'oda1', '');
  assert.equal((await veli.run('accept', 'oda1')).code, 'noinvite');
  await ali.run('invite', 'oda1', veli.fp);
  await veli.run('decline', 'oda1');
  assert.ok(ali.events.some((e) => e.type === 'channel-declined' && e.name === 'Veli'));
  assert.equal(veli.list().length, 0);
  assert.equal((await ali.run('invite', 'oda1', veli.fp)).code, 'wait');
});

test('adla katılma: olmayan kanal, boş şifre, yanlış şifre, doğru şifre', async () => {
  const w = await world();
  const ali = await w.person('Ali');
  const can = await w.person('Can');
  await ali.run('create', 'Gece', '1234');
  await ali.run('create', 'acik', '');
  assert.equal((await can.run('join', 'yok', '')).code, 'nochan');
  assert.equal((await can.run('join', 'gece', '')).code, 'needpw');
  assert.equal((await can.run('join', 'gece', '4321')).code, 'badpw');
  assert.equal(can.list().length, 0);
  assert.equal((await can.run('join', 'GECE', '1234')).ok, true);
  assert.equal((await can.run('join', 'acik', '')).ok, true, 'şifresiz kanala yalnız adla girilir');
  assert.deepEqual(can.list().map((c) => c.name).sort(), ['Gece', 'acik']);
  assert.equal((await can.run('create', 'gece', '')).code, 'taken');
  assert.equal((await can.run('create', 'genel', '')).code, 'name');
});

test('şifre denemesi sınırlanır', async () => {
  const w = await world();
  const ali = await w.person('Ali');
  const kem = await w.person('Kem');
  await ali.run('create', 'kasa', 'zor');
  const codes = [];
  for (let i = 0; i < 9; i++) codes.push((await kem.run('join', 'kasa', 'd' + i)).code);
  assert.equal(codes[7], 'badpw');
  assert.equal(codes[8], 'rate');
});

test('yalnız sahibi davet eder ve siler; üye olmayan yazamaz', async () => {
  const w = await world();
  const [ali, veli, can] = [await w.person('Ali'), await w.person('Veli'), await w.person('Can')];
  await ali.run('create', 'oda1', '');
  await veli.run('join', 'oda1', '');
  assert.equal((await veli.run('invite', 'oda1', can.fp)).code, 'denied');
  assert.equal((await veli.run('delete', 'oda1')).code, 'denied');
  assert.equal((await can.run('msg', 'oda1', 'x')).code, 'nochan');
  assert.equal((await veli.run('leave', 'oda1')).ok, true);
  assert.equal(veli.list().length, 0);
  await veli.run('join', 'oda1', '');
  assert.equal((await ali.run('delete', 'oda1')).ok, true);
  assert.ok(veli.events.some((e) => e.type === 'channel-gone' && e.reason === 'deleted'));
  assert.equal(veli.list().length, 0);
});

test('kanal içinde ad değişir; genel odadaki ad aynı kalır; başkasının adı alınamaz', async () => {
  const w = await world();
  const ali = await w.person('Ali');
  const veli = await w.person('Veli');
  await ali.run('create', 'oda1', '');
  await veli.run('join', 'oda1', '');
  assert.equal((await veli.run('nick', 'oda1', 'Kaptan')).ok, true);
  assert.ok(ali.ch('oda1').users.some((u) => u.name === 'Kaptan'));
  assert.equal(veli.c.state().name, 'Veli');
  assert.equal((await veli.run('nick', 'oda1', 'ali')).code, 'name');
  await veli.run('nick', 'oda1', '');
  assert.ok(ali.ch('oda1').users.some((u) => u.name === 'Veli'));
});

test('sunucu yeniden başlasa da kanal, sahibi ve üyeleri durur; uzun süre girilmeyen silinir', async () => {
  const w = await world();
  const ali = await w.person('Ali');
  const veli = await w.person('Veli');
  await ali.run('create', 'kalici', 'pw');
  await veli.run('join', 'kalici', 'pw');
  const w2 = await world(w.disk.json);
  const veli2 = await w2.person('Veli', veli.id);
  assert.equal(veli2.ch('kalici').name, 'kalici', 'üye şifre yazmadan geri gelir');
  const ali2 = await w2.person('Ali', ali.id);
  assert.equal(ali2.ch('kalici').owner, true);
  const old = JSON.parse(w.disk.json);
  old.list[0].used -= 61 * 86400000;
  const w3 = await world(JSON.stringify(old));
  assert.equal((await (await w3.person('Can')).run('join', 'kalici', 'pw')).code, 'nochan');
});

test('dosya parçalarla yalnız kanaldakilere gider ve bozulmadan birleşir', async () => {
  const w = await world();
  const [ali, veli, can] = [await w.person('Ali'), await w.person('Veli'), await w.person('Can')];
  await ali.run('create', 'oda1', '');
  assert.equal((await ali.c.channelFile('oda1', 'a.png', Buffer.from('x'))).code, 'alone');
  await veli.run('join', 'oda1', '');
  const data = Buffer.alloc(600 * 1024, 7);
  data[599000] = 9;
  assert.equal((await ali.c.channelFile('oda1', '..\\resim.png', data)).ok, true);
  await wait(60);
  const ev = veli.events.find((e) => e.type === 'channel-msg' && e.msg.file);
  assert.equal(ev.msg.file.name, 'resim.png');
  assert.ok(veli.c.channelGetFile(ev.msg.file.id).data.equals(data));
  assert.ok(!can.events.some((e) => e.type === 'channel-msg'));
});

test('eski sunucuda kanal açılmaz, bağlantı bozulmaz', async () => {
  const w = await world();
  const ali = await w.person('Ali');
  w.room.channels.idsOf = () => true; // dizi değil: eski karşılama
  const veli = await w.person('Veli');
  assert.equal((await veli.run('create', 'oda1', '')).code, 'old');
  assert.equal(ali.c.state().state, 'online');
});

test('şifre özeti kanal adına bağlıdır, harf büyüklüğünden etkilenmez', async () => {
  assert.equal(await passwordProof('Oda', 'a'), await passwordProof('#oda', 'a'));
  assert.notEqual(await passwordProof('oda', 'a'), await passwordProof('oda2', 'a'));
  assert.equal(await passwordProof('oda', ''), '');
});
