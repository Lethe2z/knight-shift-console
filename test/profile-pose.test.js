'use strict';
// Profil pozları: veri, seviye kilidi, vitrin durumu (setProfile), paylaşım özeti (po/sk), doğrulayıcı,
// eski kayıt uyumu ve pozların pixel-art çizimi (Mascots taklit edilir; canvas gerekmez).
const test = require('node:test');
const assert = require('node:assert/strict');
const PD = require('../src/shared/profile-data');
const V = require('../src/shared/showroom-utils');

const LV1 = 1;
const progress = (o) => Object.assign({ level: 1, xp: 0, skin: { knight: 'klasik', chicken: 'klasik' }, tokensTotal: 0, minutesTotal: 0 }, o || {});

test('10 poz var ve kimlikler benzersiz', () => {
  assert.equal(PD.POSES.length, 10);
  assert.equal(new Set(PD.POSE_IDS).size, 10);
});

test('tür dağılımı: 5 komik, 5 ciddi', () => {
  const funny = PD.POSES.filter((p) => p.kind === 'funny').length;
  const serious = PD.POSES.filter((p) => p.kind === 'serious').length;
  assert.equal(funny, 5);
  assert.equal(serious, 5);
});

test('başlangıçta açık 4 poz: 2 komik + 2 ciddi (seviye 1)', () => {
  const open = PD.unlockedPoses(LV1);
  assert.equal(open.length, 4);
  assert.equal(open.filter((p) => p.kind === 'funny').length, 2);
  assert.equal(open.filter((p) => p.kind === 'serious').length, 2);
});

test('seviye kilitleri POSE_LEVELS\'ten gelir ve tablo ile tutarlı', () => {
  for (const p of PD.POSES) assert.equal(p.level, PD.POSE_LEVELS[p.id]);
  assert.equal(PD.poseUnlocked('yumurta-saskinligi', 4), false);
  assert.equal(PD.poseUnlocked('yumurta-saskinligi', 5), true);
  assert.equal(PD.poseUnlocked('son-savas', 24), false);
  assert.equal(PD.poseUnlocked('son-savas', 25), true);
  assert.equal(PD.poseUnlocked('bilinmeyen', 99), false);
});

test('poz yardımcıları: isPoseId, poseById, defaultPose', () => {
  assert.equal(PD.isPoseId('selfie'), true);
  assert.equal(PD.isPoseId('SELFIE'), false);
  assert.equal(PD.isPoseId(42), false);
  assert.equal(PD.poseById('nope'), null);
  assert.equal(PD.defaultPose(), 'destansi-bakis');
});

test('setProfile: kilitli poz reddedilir (pose_locked), açılınca kabul edilir', () => {
  const st = V.defaultState();
  const r1 = V.setProfile(st, { pose: 'son-savas' }, 1);
  assert.equal(r1.ok, false);
  assert.equal(r1.reason, 'pose_locked');
  assert.equal(r1.state, st);
  const r2 = V.setProfile(st, { pose: 'son-savas' }, 25);
  assert.equal(r2.ok, true);
  assert.equal(r2.state.profile.pose, 'son-savas');
});

test('setProfile: bilinmeyen poz reddedilir', () => {
  const r = V.setProfile(V.defaultState(), { pose: 'yok' }, 30);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'bad_pose');
});

test('setProfile: look whitelist (^[a-z0-9_-]{1,24}$ ya da null)', () => {
  const st = V.defaultState();
  assert.equal(V.setProfile(st, { look: { k: 'Bad Id!' } }, 1).reason, 'bad_look');
  assert.equal(V.setProfile(st, { look: { c: 'x'.repeat(25) } }, 1).reason, 'bad_look');
  assert.equal(V.setProfile(st, { look: { k: 42 } }, 1).reason, 'bad_look');
  const ok = V.setProfile(st, { look: { k: 'kirmizi-2', c: null } }, 1);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.state.profile.look, { k: 'kirmizi-2', c: null });
  // Girdi durumu değişmez.
  assert.deepEqual(st.profile, V.defaultState().profile);
});

test('buildSummary: po alanı açık pozu taşır; sk görünümden (profile.look) gelir', () => {
  const st = V.defaultState();
  st.profile = { pose: 'dans-ikilisi', look: { k: 'kirmizi', c: null } };
  const s = V.buildSummary(st, progress({ level: 12 }), Date.now());
  assert.equal(s.po, 'dans-ikilisi');
  assert.equal(s.sk.k, 'kirmizi');
  assert.equal(s.sk.c, 'klasik');
});

test('buildSummary: görünüm boşsa seçili skin kullanılır', () => {
  const s = V.buildSummary(V.defaultState(), progress({ skin: { knight: 'mavi', chicken: 'altin' } }), Date.now());
  assert.equal(s.sk.k, 'mavi');
  assert.equal(s.sk.c, 'altin');
});

test('buildSummary: seviye kilidi açık değilse po yazılmaz', () => {
  const st = V.defaultState();
  st.profile = { pose: 'son-savas', look: { k: null, c: null } };
  const s = V.buildSummary(st, progress({ level: 5 }), Date.now());
  assert.equal(Object.prototype.hasOwnProperty.call(s, 'po'), false);
});

test('buildSummary: po ile özet 1500 bayt sınırında kalır', () => {
  const st = V.defaultState();
  st.profile = { pose: 'son-savas', look: { k: 'kirmizi', c: 'mavi' } };
  const s = V.buildSummary(st, progress({ level: 30 }), Date.now());
  assert.ok(s, 'özet üretilmeli');
  assert.equal(V.summaryFits(s), true);
  assert.ok(V.summaryBytes(s) <= V.MAX_SUMMARY_BYTES);
});

test('validateSummary: po opsiyonel; bilinmeyen id ve seviye üstü poz reddedilir', () => {
  const base = { v: 1, lv: 5, xp: 0, ta: 0, sk: { k: 'klasik', c: 'klasik' }, sl: {}, tv: null, fl: [], ct: [] };
  assert.equal(V.validateSummary(base).ok, true, 'po yoksa kabul');
  assert.equal(V.validateSummary(Object.assign({}, base, { po: 'nope' })).reason, 'po');
  assert.equal(V.validateSummary(Object.assign({}, base, { po: 'son-savas' })).reason, 'po');
  const good = V.validateSummary(Object.assign({}, base, { po: 'yumurta-saskinligi' }));
  assert.equal(good.ok, true);
  assert.equal(good.summary.po, 'yumurta-saskinligi');
});

test('validateSummary: bilinmeyen üst düzey alan hâlâ reddedilir', () => {
  const base = { v: 1, lv: 1, xp: 0, ta: 0, sk: { k: 'klasik', c: 'klasik' }, sl: {}, tv: null, fl: [], ct: [], html: 'x' };
  assert.equal(V.validateSummary(base).reason, 'unknown_field');
});

test('sanitizeProfile: bozuk veri varsayılana döner', () => {
  const d = { pose: 'destansi-bakis', look: { k: null, c: null } };
  assert.deepEqual(PD.sanitizeProfile(undefined), d);
  assert.deepEqual(PD.sanitizeProfile(null), d);
  assert.deepEqual(PD.sanitizeProfile('x'), d);
  assert.deepEqual(PD.sanitizeProfile({ pose: 'yok', look: 'bozuk' }), d);
  assert.deepEqual(PD.sanitizeProfile({ pose: 5, look: { k: { a: 1 }, c: 'Bad!' } }), d);
  const ok = PD.sanitizeProfile({ pose: 'selfie', look: { k: 'mavi', c: 'Büyük' } });
  assert.deepEqual(ok, { pose: 'selfie', look: { k: 'mavi', c: null } });
});

test('eski kayıt (profile alanı yok) sorunsuz yüklenir ve varsayılan poz alır', () => {
  const old = V.defaultState();
  delete old.profile;
  const st = V.sanitize(old);
  assert.deepEqual(st.profile, { pose: 'destansi-bakis', look: { k: null, c: null } });
  assert.deepEqual(V.sanitize(null).profile, { pose: 'destansi-bakis', look: { k: null, c: null } });
});

// ---- Pixel-art çizimi (Mascots taklit edilir) ----
function fakeCtx(log) {
  let fill = '#000';
  return {
    get fillStyle() { return fill; },
    set fillStyle(v) { fill = v; },
    clearRect() { log.push(['clear']); },
    fillRect(x, y, w, h) { log.push(['rect', x, y, w, h, fill]); },
  };
}

test('profile-art: 10 pozun tamamı çizilir, deterministik, birbirinden farklı', () => {
  const drawn = [];
  globalThis.Mascots = { drawLook(ctx, who, skin, x, y, o) { ctx.fillRect(0, 0, 0, 0); drawn.push([who, skin, x, y, o.legFrame]); } };
  const PA = require('../src/ui/chat/profile-art');
  const sigs = new Set();
  for (const id of PD.POSE_IDS) {
    const a = []; const b = [];
    PA.drawPose(fakeCtx(a), id, { k: 'mavi', c: null }, 0);
    PA.drawPose(fakeCtx(b), id, { k: 'mavi', c: null }, 0);
    assert.ok(a.filter((c) => c[0] === 'rect').length > 0, id + ' çizim yapmalı');
    assert.deepEqual(a, b, id + ' aynı girdiyle aynı kareyi üretmeli');
    sigs.add(JSON.stringify(a));
  }
  assert.equal(sigs.size, 10, 'her poz farklı görünmeli');
  // Şövalye ve tavuk Mascots.drawLook üzerinden çizilir; skin kimliği iletilir.
  assert.ok(drawn.some((d) => d[0] === 'knight' && d[1] === 'mavi'));
  assert.ok(drawn.some((d) => d[0] === 'chicken' && d[1] === 'klasik'));
  delete globalThis.Mascots;
});

test('profile-art: bilinmeyen poz varsayılana düşer; t=0 sabit kare', () => {
  const PA = require('../src/ui/chat/profile-art');
  const a = []; const b = [];
  PA.drawPose(fakeCtx(a), 'yok-boyle-bir-poz', null, 0);
  PA.drawPose(fakeCtx(b), PD.defaultPose(), null, 0);
  assert.deepEqual(a, b);
  const c = []; const d = [];
  PA.drawPose(fakeCtx(c), 'son-savas', null, 0);
  PA.drawPose(fakeCtx(d), 'son-savas', null, 0.0);
  assert.deepEqual(c, d);
});
