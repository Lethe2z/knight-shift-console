'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../src/main/chat/chat-store-utils');

const ROOM = 'room:sahip1';
const MSG = (text, extra) => ({ from: 'Ayşe', text, ts: 1700000000000, self: false, ...(extra || {}) });
const META = (kind, label) => ({ kind: kind || 'room', label: label || 'Oda' });

// Kotayi doldurmak icin buyuk mesajlar: 2000 karakter ASCII (~2 KB JSON).
function fillUntilFull(core, id) {
  const big = 'a'.repeat(U.MSG_TEXT_MAX);
  let guard = 0;
  while (guard++ < 100000) {
    const r = core.append(id, META('room', 'Oda'), MSG(big));
    if (!r.stored) return r;
  }
  throw new Error('kota dolmadi');
}

test('sabitler sozlesmeyle ayni', () => {
  assert.equal(U.MB, 1048576);
  assert.equal(U.QUOTA_STEP, 5 * 1048576);
  assert.equal(U.PUBLIC_MAX, 200);
  assert.equal(U.PENDING_MAX, 5000);
  assert.equal(U.MSG_TEXT_MAX, 2000);
});

test('docBytes: gercek bayt (Turkce ve emoji UTF-8 olarak sayilir)', () => {
  const doc = { v: 1, convs: {}, meta: { quotaSteps: 1 } };
  doc.convs[ROOM] = { kind: 'room', label: 'Şükrü', msgs: [MSG('çğıöşü 😀')], unread: 0 };
  const text = JSON.stringify(doc);
  assert.equal(U.docBytes(doc), Buffer.byteLength(text, 'utf8'));
  // Turkce harfler 2 bayt, emoji 4 bayt: karakter sayisindan buyuk olmali
  assert.ok(U.docBytes(doc) > text.length);
});

test('sanitizeDoc: bos/bozuk girdi bos belgeye doner, v:1 ve quotaSteps 1', () => {
  for (const bad of [null, undefined, 'x', 42, [], { v: 2, convs: {} }, { v: '1' }]) {
    assert.deepEqual(U.sanitizeDoc(bad), { v: 1, convs: {}, meta: { quotaSteps: 1 } });
  }
});

test('sanitizeDoc: zararli/bozuk konusma ve mesajlar atilir, gecerli olanlar kalir', () => {
  // __proto__ anahtari JSON.parse ile gercek ozel anahtar olarak girer (literal'de prototip olurdu).
  const protoConvs = JSON.parse('{"__proto__":{"kind":"room","msgs":[]}}');
  const raw = {
    v: 1,
    meta: { quotaSteps: 3 },
    convs: {
      ...protoConvs,
      'public:genel': { kind: 'public', msgs: [MSG('x')] },
      'room:iyi': { kind: 'room', label: 'İyi', msgs: [MSG('ok'), null, 'str', { text: 5 }], unread: -4 },
      'pm:kotu tip': { kind: 'pm', msgs: [] },
      'pm:ters': { kind: 'room', msgs: [] },
      'room:uzun': { kind: 'room', label: 'L'.repeat(500), msgs: [], unread: 123456 },
      'room:bos': 'string',
    },
  };
  const d = U.sanitizeDoc(raw);
  assert.deepEqual(Object.keys(d.convs).sort(), ['room:iyi', 'room:uzun']);
  assert.equal(d.meta.quotaSteps, 3);
  assert.equal(d.convs['room:iyi'].msgs.length, 1);
  assert.equal(d.convs['room:iyi'].unread, 0);
  assert.equal(d.convs['room:iyi'].label, 'İyi');
  assert.equal(d.convs['room:uzun'].label.length, 40);
  assert.equal(d.convs['room:uzun'].unread, U.UNREAD_MAX);
  assert.equal({}.polluted, undefined);
});

test('sanitizeDoc: quotaSteps gecersizse 1, cok buyukse reddedilir', () => {
  assert.equal(U.sanitizeDoc({ v: 1, meta: { quotaSteps: 0 }, convs: {} }).meta.quotaSteps, 1);
  assert.equal(U.sanitizeDoc({ v: 1, meta: { quotaSteps: 1.5 }, convs: {} }).meta.quotaSteps, 1);
  assert.equal(U.sanitizeDoc({ v: 1, meta: { quotaSteps: 99999 }, convs: {} }).meta.quotaSteps, 1);
});

test('sanitizePrefs: presence yalniz friends|hidden|null, remember boolean', () => {
  assert.deepEqual(U.sanitizePrefs(null), { presence: null, remember: false, shareSession: true, shareMusic: false });
  assert.deepEqual(
    U.sanitizePrefs({ presence: 'friends', remember: true }),
    { presence: 'friends', remember: true, shareSession: true, shareMusic: false },
  );
  assert.deepEqual(
    U.sanitizePrefs({ presence: 'public', remember: 'evet' }),
    { presence: null, remember: false, shareSession: true, shareMusic: false },
  );
});

test('append: kind public reddedilir; gecersiz id ve kind uyumsuzlugu reddedilir', () => {
  const c = U.createStoreCore({ now: () => 1 });
  assert.equal(c.append('public:genel', META('public'), MSG('x')).ok, false);
  assert.equal(c.append(ROOM, META('public'), MSG('x')).ok, false);
  assert.equal(c.append('room:a b', META('room'), MSG('x')).ok, false);
  assert.equal(c.append('pm:' + 'x'.repeat(71), META('pm'), MSG('x')).ok, false);
  assert.equal(c.append('pm:ayse', META('room'), MSG('x')).ok, false);
  assert.equal(c.append(ROOM, META('room'), { text: 5 }).ok, false);
  assert.equal(c.state().convs.length, 0);
});

test('append: metin 2000 birimde kirpilir, yari surrogate birakilmaz, from 40', () => {
  const c = U.createStoreCore({ now: () => 1 });
  c.append(ROOM, META('room'), MSG('a'.repeat(1999) + '😀'));
  const m = c.state().history[ROOM][0];
  assert.equal(m.text, 'a'.repeat(1999));
  c.append(ROOM, META('room'), MSG('b'.repeat(3000), { from: 'x'.repeat(100) }));
  const m2 = c.state().history[ROOM][1];
  assert.equal(m2.text.length, 2000);
  assert.equal(m2.from.length, 40);
});

test('append: ts sayi degilse now() kullanilir', () => {
  const c = U.createStoreCore({ now: () => 777 });
  c.append(ROOM, META('room'), { from: 'a', text: 'b', ts: 'abc', self: true });
  assert.equal(c.state().history[ROOM][0].ts, 777);
  assert.equal(c.state().history[ROOM][0].self, true);
});

test('kota: varsayilan 5 MB; addQuota ile 5 MB artar', () => {
  const c = U.createStoreCore({});
  assert.equal(c.quota(), 5 * U.MB);
  assert.equal(c.addQuota().ok, true);
  assert.equal(c.quota(), 10 * U.MB);
  assert.equal(c.state().quotaSteps, 2);
});

test('kota dolunca mesaj pending kuyruguna girer, stored=false, askQuota=true (ilk gecis)', () => {
  const c = U.createStoreCore({});
  const last = fillUntilFull(c, ROOM);
  assert.equal(last.stored, false);
  assert.equal(last.askQuota, true);
  assert.equal(c.state().pending, 1);
  assert.equal(c.full(), true);
  const second = c.append(ROOM, META('room'), MSG('sonraki'));
  assert.equal(second.stored, false);
  assert.equal(second.askQuota, false, 'ayni seri icinde tekrar soru yok');
  assert.equal(c.state().pending, 2);
});

test('kota asilmaz: used() her zaman quota() altinda kalir ve used == gercek bayt', () => {
  const c = U.createStoreCore({});
  fillUntilFull(c, ROOM);
  assert.ok(c.used() <= c.quota());
  assert.equal(c.used(), U.docBytes(c.docForWrite()));
});

test('used() onbellegi: ekleme, unread, silme sonrasi gercek bayta esit', () => {
  const c = U.createStoreCore({});
  c.append(ROOM, META('room', 'Oda'), MSG('bir'));
  c.append('pm:ayse', META('pm', 'Ayşe'), MSG('iki 😀'));
  assert.equal(c.used(), U.docBytes(c.docForWrite()));
  c.markUnread(ROOM); c.markUnread(ROOM); c.clearUnread('pm:ayse');
  assert.equal(c.used(), U.docBytes(c.docForWrite()));
  c.append(ROOM, META('room', 'Yeni Ad'), MSG('üç'));
  assert.equal(c.used(), U.docBytes(c.docForWrite()));
  c.clear([ROOM]);
  assert.equal(c.used(), U.docBytes(c.docForWrite()));
  c.addQuota();
  assert.equal(c.used(), U.docBytes(c.docForWrite()));
});

test('state.convs bytes: her konusmanin kendi JSON baytidir', () => {
  const c = U.createStoreCore({});
  c.append(ROOM, META('room', 'Oda'), MSG('çok ğ'));
  const s = c.state();
  const conv = c.docForWrite().convs[ROOM];
  assert.equal(s.convs[0].bytes, Buffer.byteLength(JSON.stringify(conv), 'utf8'));
  assert.equal(s.convs[0].count, 1);
});

test('clear(ids): secilen konusmalar ve bekleyen mesajlari gider, sonra bekleyenler yazilir', () => {
  const c = U.createStoreCore({});
  c.append('pm:ayse', META('pm', 'Ayşe'), MSG('küçük'));
  fillUntilFull(c, ROOM);
  const before = c.state().pending;
  assert.ok(before > 0);
  const r = c.clear([ROOM]);
  assert.equal(r.ok, true);
  assert.equal(r.removed, 1);
  const s = c.state();
  assert.equal(s.convs.some((x) => x.id === ROOM), false);
  assert.equal(s.pending, 0, 'silinen odanin bekleyen mesajlari da gitti ve kalan bekleyen yok');
  assert.equal(s.history['pm:ayse'].length, 1);
  assert.equal(c.used(), U.docBytes(c.docForWrite()));
});

test('clear: kismen sigan bekleyenler sigdigi kadar yazilir, sigmayan bekleyen kalir', () => {
  const c = U.createStoreCore({});
  const other = 'pm:bir';
  fillUntilFull(c, ROOM); // ROOM dolu
  // ROOM'a bekleyen mesajlar; pm:bir'e de bekleyen (ayni kuyruk)
  c.append(other, META('pm', 'Bir'), MSG('x'.repeat(10)));
  assert.ok(c.state().pending >= 2);
  const before = c.state().pending;
  // Dolu odayi silmek yerine bos bir konusma silmek: hic yer acilmaz
  c.clear(['pm:yok']);
  assert.equal(c.state().pending, before, 'hicbir sey acilmadi, bekleyenler yerinde');
  // Odayı silince kuyruk bosalir (oda bekleyenleri de silinir; pm:bir bekleyeni sigar)
  c.clear([ROOM]);
  assert.equal(c.state().pending, 0);
  assert.equal(c.state().history[other].length, 1);
});

test('clear: gecersiz liste ya da 100 ustu reddedilir', () => {
  const c = U.createStoreCore({});
  assert.equal(c.clear([]).ok, false);
  assert.equal(c.clear(null).ok, false);
  assert.equal(c.clear(Array.from({ length: 101 }, (_, i) => 'room:' + i)).ok, false);
  assert.equal(c.clear(['room:x', 5, 'bozuk id']).ok, true);
});

test('clearAll: her seyi siler, bekleyenler dahil, overflow sifirlanir', () => {
  const c = U.createStoreCore({});
  fillUntilFull(c, ROOM);
  c.append('pm:ayse', META('pm', 'Ayşe'), MSG('x'));
  assert.ok(c.state().pending > 0);
  assert.equal(c.clearAll().ok, true);
  const s = c.state();
  assert.deepEqual(s.convs, []);
  assert.equal(s.pending, 0);
  assert.equal(s.overflow, 0);
  assert.equal(s.used, U.docBytes(c.docForWrite()));
});

test('addQuota: kota +5 MB; bekleyenler sigan kadar yazilir; hala doluysa askQuota', () => {
  const c = U.createStoreCore({});
  fillUntilFull(c, ROOM);
  const pendingBefore = c.state().pending;
  const r = c.addQuota();
  assert.equal(r.ok, true);
  const s = c.state();
  assert.ok(s.pending < pendingBefore, 'bekleyenlerden bir kisim yazildi');
  assert.ok(s.used <= s.quota);
  // Bu noktada 5 MB daha cok yer var; hepsi sigmadiysa hala dolu
  assert.equal(r.askQuota, c.full());
});

test('kota dolu iken silme yok: hicbir konusma otomatik silinmez', () => {
  const c = U.createStoreCore({});
  c.append('pm:ayse', META('pm', 'Ayşe'), MSG('ilk'));
  fillUntilFull(c, ROOM);
  const convsBefore = c.state().convs.map((x) => x.id).sort();
  c.append('pm:ayse', META('pm', 'Ayşe'), MSG('ikinci'));
  assert.deepEqual(c.state().convs.map((x) => x.id).sort(), convsBefore);
  assert.equal(c.state().history['pm:ayse'].length, 1, 'bekleyen mesaj henuz yazilmadi');
});

test('overflow: PENDING_MAX asilinca overflow artar, mesaj yine de bellekte tutulur', () => {
  const c = U.createStoreCore({});
  fillUntilFull(c, ROOM);
  for (let i = 0; i < U.PENDING_MAX; i++) c.append(ROOM, META('room'), MSG('p' + i));
  assert.equal(c.state().pending, U.PENDING_MAX + 1);
  assert.equal(c.state().overflow, 1);
  c.append(ROOM, META('room'), MSG('ekstra'));
  assert.equal(c.state().pending, U.PENDING_MAX + 2);
  assert.equal(c.state().overflow, 2);
});

test('markUnread/clearUnread: var olan konusma; 9999 ust sinir; bilinmeyen id reddedilir', () => {
  const c = U.createStoreCore({});
  assert.equal(c.markUnread(ROOM).ok, false);
  c.append(ROOM, META('room'), MSG('x'));
  for (let i = 0; i < 10005; i++) c.markUnread(ROOM);
  assert.equal(c.state().convs[0].unread, U.UNREAD_MAX);
  assert.equal(c.clearUnread(ROOM).ok, true);
  assert.equal(c.state().convs[0].unread, 0);
  assert.equal(c.used(), U.docBytes(c.docForWrite()));
});

test('markUnread: yalniz bekleyen mesaji olan konusma da sayilir', () => {
  const c = U.createStoreCore({});
  fillUntilFull(c, ROOM);
  c.append('pm:ayse', META('pm', 'Ayşe'), MSG('bekleyen'));
  assert.equal(c.markUnread('pm:ayse').ok, true);
  assert.equal(c.state().convs.find((x) => x.id === 'pm:ayse').unread, 1);
  assert.equal(c.state().history['pm:ayse'].length, 0, 'mesaj henuz yazilmadi');
});

test('takeDirty: degisiklikten sonra true, sonra sifirlanir; markDirty geri koyar', () => {
  const c = U.createStoreCore({});
  assert.equal(c.takeDirty(), false);
  c.append(ROOM, META('room'), MSG('x'));
  assert.equal(c.takeDirty(), true);
  assert.equal(c.takeDirty(), false);
  c.markDirty();
  assert.equal(c.takeDirty(), true);
});

test('setPrefs / decide: dogrulama ve karar bayragi', () => {
  const c = U.createStoreCore({});
  assert.equal(c.state().prefs.decided, true);
  assert.equal(c.state().prefs.presence, 'friends', 'secim yoksa herkes cevrimici baslar');
  assert.equal(c.setPrefs({ presence: 'vahşi' }).ok, false);
  assert.equal(c.setPrefs({ remember: 'evet' }).ok, false);
  assert.equal(c.decide({ presence: null, remember: true }).ok, false);
  assert.equal(c.decide({ presence: 'friends' }).ok, false);
  assert.equal(c.decide({ presence: 'friends', remember: false }).ok, true);
  assert.deepEqual(c.state().prefs, { presence: 'friends', remember: false, shareSession: true, shareMusic: false, decided: true });
  assert.deepEqual(c.prefsForWrite(), { v: 1, presence: 'friends', remember: false, shareSession: true, shareMusic: false });
});

test('acilis: remember=true ve secim kayitliysa decided baslangicta true; remember=false ise sorulur', () => {
  const kayitli = U.createStoreCore({ prefs: { presence: 'hidden', remember: true } });
  assert.equal(kayitli.state().prefs.decided, true);
  const hatirlamadi = U.createStoreCore({ prefs: { presence: 'hidden', remember: false } });
  assert.equal(hatirlamadi.state().prefs.decided, false);
  assert.equal(hatirlamadi.state().prefs.presence, 'hidden');
  const bos = U.createStoreCore({ prefs: { presence: null, remember: true } });
  assert.equal(bos.state().prefs.decided, true, 'secim yoksa sorulmaz');
});

test('setPrefs: kismi guncelleme yalniz verilen alani degistirir', () => {
  const c = U.createStoreCore({ prefs: { presence: 'friends', remember: true } });
  assert.equal(c.setPrefs({ remember: false }).ok, true);
  assert.deepEqual(c.prefsForWrite(), { v: 1, presence: 'friends', remember: false, shareSession: true, shareMusic: false });
});

test('genel sohbet cekirdekte hic saklanmaz: convs yalniz room/pm', () => {
  const c = U.createStoreCore({});
  c.append('room:a', META('room'), MSG('x'));
  c.append('pm:b', META('pm'), MSG('y'));
  assert.ok(c.state().convs.every((x) => x.kind === 'room' || x.kind === 'pm'));
});

test('konusma bayt onbellegi: karisik islemlerden sonra her konusma gercek JSON baytina esit', () => {
  const c = U.createStoreCore({});
  c.append(ROOM, META('room', 'Oda'), MSG('bir ğüş 😀'));
  c.append('pm:ayse', META('pm', 'Ayşe'), MSG('iki'));
  c.state();
  c.markUnread(ROOM); c.markUnread('pm:ayse'); c.clearUnread(ROOM);
  c.append(ROOM, META('room', 'Yeni Ad'), MSG('üç'));
  fillUntilFull(c, 'pm:dolu');
  c.clear(['pm:dolu']);
  c.append('pm:ayse', META('pm', ''), MSG('dört'));
  const doc = c.docForWrite();
  for (const x of c.state().convs) {
    assert.equal(x.bytes, Buffer.byteLength(JSON.stringify(doc.convs[x.id]), 'utf8'), x.id);
  }
  assert.equal(c.state(false).history, undefined);
  assert.ok(c.state().history[ROOM]);
});
