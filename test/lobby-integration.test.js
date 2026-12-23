'use strict';
// Istemci (lobby-client.js) + GERCEK oda mantigi (lobby-server/lobby-core.js) uctan uca; ag yok, sahte WebSocket cifti.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const { createLobiClient } = require('../src/main/chat/lobby-client');
const { generateIdentity, fingerprint } = require('../src/main/chat/chat-identity');

const flush = () => new Promise((r) => setImmediate(r));
const settle = async () => { await new Promise((r) => setTimeout(r, 150)); await flush(); };

async function setup(adminPk) {
  const core = await import(pathToFileURL(path.join(__dirname, '..', 'lobby-server', 'lobby-core.js')).href);
  const clock = { t: Date.now() };
  const room = new core.LobbyRoom({ adminPk, now: () => clock.t });
  const sockets = new Map();
  let seq = 0;
  const dispatch = (acts) => {
    for (const a of acts || []) {
      const ws = sockets.get(a.to !== undefined ? a.to : a.close);
      if (!ws) continue;
      if (a.close !== undefined) ws.serverClose(a.code || 1000);
      else ws.serverSend(a.frame);
    }
  };
  class FakeWS {
    constructor(url) {
      this.url = url;
      this.id = 'c' + (++seq);
      this.readyState = 0;
      this.h = {};
      sockets.set(this.id, this);
      setImmediate(async () => {
        this.readyState = 1;
        dispatch(await room.join(this.id, { ipHash: 'a'.repeat(64) }));
        this.fire('open');
      });
    }
    on(ev, fn) { (this.h[ev] = this.h[ev] || []).push(fn); }
    fire(ev, ...a) { for (const fn of this.h[ev] || []) fn(...a); }
    send(s) { room.onFrame(this.id, s).then(dispatch); }
    serverSend(frame) { if (this.readyState === 1) this.fire('message', JSON.stringify(frame), false); }
    serverClose(code) { if (this.readyState === 3) return; this.readyState = 3; this.fire('close', code, ''); }
    close() { if (this.readyState === 3) return; this.readyState = 3; dispatch(room.onClose(this.id)); this.fire('close', 1000, ''); }
    terminate() { this.close(); }
  }
  const mk = (name, idn) => {
    const id = idn || generateIdentity();
    const events = [];
    const timers = new Set();
    const c = createLobiClient({
      identity: { publicKey: id.publicKey, privateJwk: id.privateJwk, fp: fingerprint(id.publicKey) },
      WebSocket: FakeWS,
      now: () => clock.t,
      emit: (ev) => events.push(ev),
      setTimer: (fn, ms) => { const h = { fn, ms }; timers.add(h); return h; },
      clearTimer: (h) => timers.delete(h),
    });
    c.configure({ url: 'wss://lobi.example.workers.dev', name });
    return { id, c, events, timers, fp: fingerprint(id.publicKey) };
  };
  // Sahte saati ilerletip odanin toplu kullanici listesi gonderimini tetikler (2 sn sinirini asar).
  const tick = async (ms = 3000) => { clock.t += ms; dispatch(room.tick(clock.t)); await new Promise((r) => setTimeout(r, 100)); };
  return { core, room, mk, tick };
}

test('uctan uca: iki istemci birbirini listede gorur ve genel odada konusur', async () => {
  const { mk, tick } = await setup(null);
  const a = mk('Ayse');
  const b = mk('Burak');
  a.c.connect();
  b.c.connect();
  await settle();
  await tick();
  const lastUsers = (x) => [...x.events].reverse().find((e) => e.type === 'users');
  assert.ok(lastUsers(a), 'a liste almali');
  assert.ok(lastUsers(a).users.some((u) => u.name === 'Burak'));
  a.c.sendChat('merhaba lobi');
  await settle();
  const got = b.events.find((e) => e.type === 'chat' && e.msg.text === 'merhaba lobi');
  assert.ok(got, 'b mesaji almali');
  assert.equal(got.msg.name, 'Ayse');
  assert.equal(got.msg.self, false);
  assert.ok(a.events.find((e) => e.type === 'chat' && e.msg.self === true));
  a.c.shutdown();
  b.c.shutdown();
});

test('uctan uca: ayni ad ikinci kisiye verilmez', async () => {
  const { mk } = await setup(null);
  const a = mk('Ayse');
  const b = mk('ayse');
  a.c.connect();
  await settle();
  b.c.connect();
  await settle();
  assert.ok(b.events.some((e) => e.type === 'err' && e.code === 'name'), JSON.stringify(b.events.slice(-3)));
  a.c.shutdown();
  b.c.shutdown();
});

test('uctan uca: yonetici atar (yeniden baglanma yok), yonetici olmayan atamaz', async () => {
  const adminId = generateIdentity();
  const { mk } = await setup(adminId.publicKey);
  const admin = mk('Lethe', adminId);
  const u1 = mk('Misafir');
  const u2 = mk('Digeri');
  for (const x of [admin, u1, u2]) x.c.connect();
  await settle();
  // Yonetici olmayan atamaz
  const denied = u1.c.kick(u2.fp);
  await settle();
  assert.ok(!u2.events.some((e) => e.type === 'err' && e.code === 'kicked'));
  assert.equal(denied && denied.ok, false, 'istemci yonetici olmadan komut gondermemeli');
  // Yonetici atar
  admin.c.kick(u2.fp);
  await settle();
  assert.ok(u2.events.some((e) => e.type === 'err' && e.code === 'kicked') || u2.events.some((e) => e.type === 'state' && e.state === 'off'), JSON.stringify(u2.events.slice(-4)));
  assert.equal([...u2.timers].filter((h) => h.ms >= 2000 && h.ms <= 60000 && h.ms !== 25000).length, 0, 'yeniden baglanma zamanlayicisi olmamali');
  for (const x of [admin, u1, u2]) x.c.shutdown();
});

test('uctan uca: yonetici engeli listede gorur; engel kaldirilinca listeden cikar ve kurban yeniden girer', async () => {
  const adminId = generateIdentity();
  const { mk, tick } = await setup(adminId.publicKey);
  const admin = mk('Lethe', adminId);
  const u = mk('Misafir');
  admin.c.connect();
  u.c.connect();
  await settle();
  assert.deepEqual(admin.c.state().bans, [], 'karsilamada otomatik istenen liste bos');

  // Komut hizi: 10 sn'de 2 komut. Her komut oncesi sahte saat ilerletilir.
  await tick(10000);
  assert.equal(admin.c.ban(u.fp).ok, true);
  await settle();
  const banned = admin.c.state().bans;
  assert.equal(banned.length, 1);
  assert.equal(banned[0].fp, u.fp);
  assert.equal(banned[0].name, 'Misafir');
  assert.ok(typeof banned[0].ts === 'number' && banned[0].ts > 0, 'engel zamani kaydedilmis');
  assert.ok(u.events.some((e) => e.type === 'err' && e.code === 'banned'), 'kurban engellendi');
  assert.ok(admin.events.some((e) => e.type === 'bans' && e.bans.some((b) => b.fp === u.fp)), 'yonetici bans olayi aldi');

  await tick(10000);
  assert.equal(admin.c.banlist().ok, true);
  await settle();
  assert.equal(admin.c.state().bans.length, 1, 'banlist yaniti ayni listeyi getirir');

  await tick(10000);
  assert.equal(admin.c.unban(u.fp).ok, true);
  await settle();
  assert.deepEqual(admin.c.state().bans, [], 'engel kaldirilinca liste bos');

  const back = mk('Misafir', u.id);
  back.c.connect();
  await settle();
  assert.equal(back.c.state().state, 'online', 'engel kalkinca yeniden girebilir');
  for (const x of [admin, back]) x.c.shutdown();
});
