'use strict';
// Oda radyosu arayüzü: oda sahibi YouTube çalarken komut yayınlar; dinleyici aynı videoyu kendi oynatıcısında,
// aynı konumda açar ve takip eder. Ses AKTARILMAZ. Yerel dosyalar paylaşılamaz. Tüm DOM createElement/textContent.
// Bağımlılıklar: window.dc.chat, window.DCRadio (radio-utils.js), window.DCPlayerBridge (renderer.js).
(function () {
  if (!window.dc || !window.dc.chat || !window.DCRadio) return;
  const RU = window.DCRadio;
  const chat = window.dc.chat;
  const BR = () => window.DCPlayerBridge;

  let cs = null;              // son sohbet durumu (client bölümü)
  let publishing = false;     // sahip: radyo açık
  let lastPub = null;         // sahip: son yayınlanan {on,vid,playing,pos,at}
  let pubTimer = 0;
  let listening = false;      // dinleyici: radyoyu takip ediyor
  let optOut = false;         // dinleyici: kullanıcı kapattı (oturum boyunca yeniden otomatik açılmaz)
  let lastRadio = null;       // son alınan komut {radio, receivedAt}
  let loading = false;        // kendi yüklememiz (kancayı tetiklemesin)
  let driftTimer = 0;
  let note = '';

  const isOwner = () => !!(cs && cs.status === 'on' && cs.isOwner);
  const inRoom = () => !!(cs && cs.status === 'on');
  const ownerName = () => {
    const p = cs && cs.peers ? cs.peers.find((x) => x.owner) : null;
    return p ? p.name : tr('oda sahibi');
  };

  // ---- Arayüz çubuğu (Müzik sekmesi, sağ sütunun üstü) ----
  let bar = null; let msgEl = null; let btnOwner = null; let btnListen = null;
  function h(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function mount() {
    const right = document.querySelector('#view-music .music-right');
    if (!right || bar) return;
    bar = h('div', 'radio-bar');
    bar.id = 'radioBar';
    bar.hidden = true;
    msgEl = h('span', 'radio-msg');
    msgEl.setAttribute('role', 'status');
    btnOwner = h('button', 'btn sm primary radio-btn');
    btnOwner.type = 'button';
    btnOwner.addEventListener('click', toggleOwner);
    btnListen = h('button', 'btn sm radio-btn');
    btnListen.type = 'button';
    btnListen.addEventListener('click', toggleListen);
    bar.appendChild(h('span', 'radio-ico', '📻'));
    bar.appendChild(msgEl);
    bar.appendChild(btnOwner);
    bar.appendChild(btnListen);
    right.insertBefore(bar, right.firstChild);
    paint();
  }
  function paint() {
    if (!bar) return;
    const show = inRoom();
    bar.hidden = !show;
    if (!show) return;
    btnOwner.hidden = !isOwner();
    btnListen.hidden = isOwner() || !(lastRadio && lastRadio.radio.on);
    if (isOwner()) {
      btnOwner.textContent = publishing ? tr('Radyoyu durdur') : tr('Radyoyu çal');
      msgEl.textContent = (publishing ? tr('Radyo açık: çaldığın YouTube parçası odadakilerde eş zamanlı çalar. ') : tr('Radyoyu açınca Müzik sekmesinde çalan YouTube parçası odadakilerde de çalar. ')) +
        tr('Yerel dosyalar radyoda paylaşılamaz.') + (note ? ' ' + note : '');
    } else {
      btnListen.textContent = listening ? tr('Radyoyu kapat') : tr('Radyoyu dinle');
      if (listening) msgEl.textContent = tr('Radyo: ') + ownerName() + tr(' yayında, eş zamanlı dinliyorsun (ses %50).');
      else if (lastRadio && lastRadio.radio.on) msgEl.textContent = tr('Radyo: ') + ownerName() + tr(' yayında. Kapalı; kendi müziğini dinliyorsun.');
      else msgEl.textContent = tr('Radyo yayını yok.');
    }
    document.body.classList.toggle('radio-on', listening || publishing);
  }

  // ---- Sahip: yayın ----
  function pubTick() {
    if (!publishing) return;
    if (!isOwner()) { stopOwner(false); return; }
    const br = BR();
    if (!br) return;
    const cur = br.getPlayback();
    if (!cur) {
      note = br.localPlaying() ? tr('(Şu an yerel dosya çalıyor: yayınlanmıyor.)') : tr('(YouTube parçası çalınca yayınlanır.)');
      paint();
      return;
    }
    note = '';
    const now = Date.now();
    const c = { vid: cur.vid, pos: cur.pos === null ? 0 : cur.pos, playing: cur.playing };
    if (!RU.shouldPublish(lastPub, c, now)) return;
    lastPub = { on: true, vid: c.vid, playing: c.playing, pos: c.pos, at: now };
    chat.radioPublish({ on: true, vid: c.vid, pos: c.pos, playing: c.playing }).catch(() => {});
    paint();
  }
  function startOwner() {
    publishing = true;
    lastPub = null;
    clearInterval(pubTimer);
    pubTimer = setInterval(pubTick, 2000);
    pubTick();
    paint();
  }
  function stopOwner(tell) {
    publishing = false;
    clearInterval(pubTimer);
    pubTimer = 0;
    if (tell !== false) chat.radioPublish({ on: false }).catch(() => {});
    lastPub = null;
    note = '';
    paint();
  }
  function toggleOwner() {
    if (!isOwner()) return;
    if (publishing) stopOwner(true); else startOwner();
  }

  // ---- Dinleyici: takip ----
  function apply(plan) {
    const br = BR();
    if (!br) return;
    switch (plan.action) {
      case 'load': loading = true; try { br.load(plan.vid, plan.start); } finally { loading = false; } break;
      case 'seek': br.seek(plan.pos); break;
      case 'play': br.play(); break;
      case 'pause': br.pause(); break;
      case 'stop': br.stop(); break;
      default: break;
    }
  }
  function sync() {
    if (!listening || !lastRadio || !BR()) return;
    const cur = BR().getPlayback();
    apply(RU.planSync(cur, lastRadio.radio, lastRadio.receivedAt, Date.now()));
  }
  function startListening() {
    listening = true;
    optOut = false;
    if (BR()) BR().setVolume(RU.LIMITS.DEFAULT_VOLUME);
    clearInterval(driftTimer);
    driftTimer = setInterval(sync, 3000);
    sync();
    paint();
  }
  function stopListening(user) {
    if (!listening) return;
    listening = false;
    clearInterval(driftTimer);
    driftTimer = 0;
    if (user) optOut = true;
    paint();
  }
  function toggleListen() {
    if (listening) { stopListening(true); if (BR()) BR().stop(); } else startListening();
  }

  function onRadio(ev) {
    if (isOwner() || !ev || !ev.radio) return;
    const receivedAt = (Number.isFinite(ev.at) ? ev.at : Date.now()) - (Number.isFinite(ev.age) ? ev.age : 0);
    lastRadio = { radio: ev.radio, receivedAt };
    if (!ev.radio.on) {
      if (listening) { apply({ action: 'stop' }); stopListening(false); }
      paint();
      return;
    }
    if (!listening && !optOut) startListening();
    else { sync(); paint(); }
  }

  function onState(st) {
    cs = st && st.client ? st.client : null;
    if (!inRoom()) {
      if (publishing) stopOwner(false);
      if (listening) { stopListening(false); }
      lastRadio = null;
      optOut = false;
    } else if (!isOwner() && publishing) stopOwner(false);
    // Sahip odadan ayrıldıysa (peers listesinde owner yok) dinleyici radyoyu bırakır
    if (inRoom() && !isOwner() && listening && !(cs.peers || []).some((p) => p.owner)) {
      apply({ action: 'stop' });
      stopListening(false);
      lastRadio = null;
    }
    paint();
  }

  chat.onEvent((ev) => {
    if (!ev || typeof ev !== 'object') return;
    if (ev.type === 'state') onState(ev.state);
    else if (ev.type === 'radio') onRadio(ev);
  });
  chat.state().then((st) => { if (st && st.client) onState(st); }).catch(() => {});

  const tryHook = () => {
    if (BR()) BR().setHook(() => { if (!loading && listening) stopListening(true); });
  };
  tryHook();
  mount();
  window.DCRadioUI = { toggleOwner, isOwner, isPublishing: () => publishing, isListening: () => listening };
})();
