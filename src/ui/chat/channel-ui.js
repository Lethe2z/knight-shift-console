'use strict';
// Özel kanallar: "+" sayfası (kanal aç / katıl), kanal sekmeleri ve davet kartı.
// Veri window.dc.lobi'den gelir; satır, menü ve ad düzenleme parçaları genel odayla ortaktır (DCLobiKit).
(function () {
  const api = window.dc && window.dc.lobi;
  const chat = window.DCChatPanel;
  const kit = window.DCLobiKit;
  const U = window.DCLobiUI;
  if (!api || !api.channel || !chat || !kit) return;
  const { el, btn, say } = kit;

  const pages = new Map(); // kanal -> sayfa (channelPage)
  let host = null;
  let start = null;        // "+" sayfası

  const call = (op, name, arg) => api.channel(op, name, arg).catch(() => null)
    .then((r) => r || { ok: false, error: tr('İşlem yapılamadı.') });

  // ---------- "+" sayfası ----------
  function form(title, hint, action, op) {
    const f = el('form', 'chat-sec');
    f.noValidate = true;
    const input = (label, type, max) => {
      const wrap = el('label', 'chat-field', label);
      const i = el('input');
      i.type = type;
      i.maxLength = max;
      i.autocomplete = 'off';
      i.spellcheck = false;
      wrap.append(i);
      f.append(wrap);
      return i;
    };
    f.append(el('h3', 'chat-h', title), el('p', 'chat-hint', hint));
    const name = input(tr('Kanal adı'), 'text', 21);
    const password = input(tr('Şifre (boş bırakabilirsin)'), 'password', 64);
    const go = btn(action, 'primary');
    go.type = 'submit';
    const msg = el('div', 'chat-status');
    msg.setAttribute('role', 'status');
    f.append(go, msg);

    async function submit() {
      if (go.disabled) return;
      go.disabled = true;
      msg.textContent = '';
      const r = await call(op, name.value, password.value);
      go.disabled = false;
      if (!r.ok) {
        msg.textContent = r.error;
        (r.code === 'needpw' || r.code === 'badpw' ? password : name).focus();
        return;
      }
      name.value = '';
      password.value = '';
      await refresh();
      chat.showChannel(r.id);
    }
    f.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    return { root: f, name, password, submit };
  }

  function startPage() {
    const root = el('div', 'chan-page chan-start');
    const create = form(tr('Kanal aç'), tr('Kanal senin olur. Sonra genel odada birine sağ tıklayıp davet edersin.'), tr('Aç'), 'create');
    const join = form(tr('Kanala katıl'), tr('Davet almadıysan kanalın adını yaz; şifresi varsa onu da.'), tr('Katıl'), 'join');
    const note = el('p', 'chat-hint', tr('Kanalı yalnız içindekiler görür. Mesajlar uçtan uca şifreli değildir; oda sunucusunu işleten kişi görebilir. Sunucu mesajları diske yazmaz.'));
    const own = btn(tr('Kendi bilgisayarından oda aç (gelişmiş)'), 'ghost', () => chat.showOwnRoom());
    root.append(create.root, join.root, note, own);
    return { root, create, join, focus: () => create.name.focus() };
  }

  // ---------- Kanal sayfası ----------
  function channelPage(id) {
    let info = null;       // son kanal durumu
    let last = { fp: '', ts: 0 };
    let shown = null;      // katıldı/ayrıldı satırları için önceki kişiler
    let bottom = true;
    let unread = 0;
    const seen = new Set();

    const root = el('div', 'chan-page');
    const bar = el('div', 'chan-bar');
    const about = el('span', 'chan-about');
    bar.append(about);

    const log = el('div', 'lobi-log');
    log.setAttribute('role', 'log');
    log.setAttribute('aria-live', 'polite');
    const empty = el('p', 'chat-empty');
    log.append(empty);
    log.addEventListener('scroll', () => { bottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40; });
    const toEnd = () => { log.scrollTop = log.scrollHeight; };
    new ResizeObserver(() => { if (bottom) toEnd(); }).observe(log);

    const people = el('div', 'lobi-users');
    const count = el('div', 'chat-users-head');
    const ul = el('ul', 'lobi-ul');
    people.append(count, ul);
    const body = el('div', 'lobi-body');
    body.append(log, people);

    const status = el('div', 'lobi-status');
    status.setAttribute('role', 'status');
    const tell = (t) => say(status, t);

    const composer = el('form', 'lobi-composer chan-composer');
    const nick = kit.nickEditor(rename);
    const input = el('input', 'lobi-input');
    input.type = 'text';
    input.maxLength = U.LIMIT.text;
    input.autocomplete = 'off';
    input.spellcheck = false;
    const send = btn(tr('Gönder'), 'primary');
    send.type = 'submit';
    composer.append(nick.button, nick.input, input, send);
    const keys = kit.inputKeys(input, () => info.users.filter((u) => !u.self).map((u) => u.name), () => {});
    const attach = window.DCChatAttach.create({
      api: {
        sendFile: ({ name, data }) => api.channelFile({ ch: id, name, data }),
        getFile: api.channelGetFile,
        saveFile: api.channelSaveFile,
      },
      log, composer, input, target: () => undefined, say: tell,
    });
    composer.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    root.append(bar, body, status, composer);

    const me = () => info.users.find((u) => u.self);
    function address(name) {
      input.value = input.value ? input.value.trimEnd() + ' ' + name + ' ' : name + ': ';
      input.focus();
    }

    function append(node) {
      empty.remove();
      log.append(node);
      while (log.childElementCount > U.LIMIT.log) log.firstElementChild.remove();
      if (bottom) toEnd();
    }
    function addInfo(text, cls) {
      last = { fp: '', ts: 0 };
      const line = el('div', 'lobi-line info' + (cls ? ' ' + cls : ''));
      line.append(el('span', 'lobi-t', U.fmtTime(Date.now())), el('span', 'lobi-x', text));
      append(line);
    }
    // Dönen: yeni satır mı (yeniden bağlanınca gelen geçmiş ikinci kez yazılmaz)
    function addMessage(m) {
      const key = m.file ? m.file.id : [m.ts, m.fp, m.text].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      append(kit.messageLine(m, { myName: (me() || {}).name, last, address, content: m.file && attach.card(m.file, m.self) }));
      last = { fp: m.fp, ts: m.ts };
      return true;
    }

    async function rename(name) {
      const r = await call('nick', id, name);
      if (!r.ok) { tell(r.error); return; }
      nick.edit(false);
      input.focus();
    }

    function command(cmd, arg) {
      if (cmd === 'nick') { if (arg) rename(arg); else nick.edit(true); }
      else if (cmd === 'clear') { log.replaceChildren(empty); last = { fp: '', ts: 0 }; }
      else if (cmd === 'join') kit.joinCommand(arg);
      else if (cmd === 'leave') leave();
      else if (cmd === 'help') {
        addInfo(tr('/nick yeni-ad · /clear ekranı temizler'));
        addInfo(tr('/join kanal şifre · kanala katılır'));
        addInfo(tr('/leave kanaldan ayrılır'));
      } else { tell(tr('Bilinmeyen komut. Liste için /help yaz.')); return; }
      input.value = '';
    }

    async function submit() {
      if (attach.hasPending() && !(await attach.sendPending())) return;
      const line = input.value.trim();
      if (!line) return;
      const { cmd, arg, text } = U.parseInput(line);
      if (cmd) { command(cmd, arg); return; }
      keys.remember(line);
      input.value = '';
      bottom = true;
      toEnd();
      const r = await call('msg', id, text);
      if (r.ok) return;
      if (!input.value) input.value = line;
      tell(r.error);
    }

    async function leave() {
      if (info.owner) { tell(tr('Kanalın sahibisin; ayrılmak yerine kanalı silebilirsin.')); return; }
      const r = await call('leave', id);
      if (!r.ok) tell(r.error);
    }

    function paintPeople(users) {
      if (users.length && shown && shown.length) {
        const diff = U.presenceDiff(shown, users);
        for (const name of diff.joined) addInfo(name + tr(' katıldı'), 'join');
        for (const name of diff.left) addInfo(name + tr(' ayrıldı'), 'join');
        for (const u of users) {
          const old = shown.find((x) => x.fp === u.fp);
          if (old && old.name !== u.name) addInfo(tr`${old.name} artık ${u.name}`);
        }
      }
      if (JSON.stringify(users) === JSON.stringify(shown)) return;
      if (users.length) shown = users;
      count.textContent = users.length + tr(' kişi');
      kit.closeMenu(false);
      ul.replaceChildren(...users.slice().sort((a, b) => a.name.localeCompare(b.name, 'tr')).map((u) => {
        const li = el('li', 'lobi-li');
        const b = el('button', 'lobi-user' + (u.self ? ' me' : ''));
        b.type = 'button';
        b.setAttribute('aria-haspopup', 'menu');
        const name = el('span', 'lobi-uname', u.name);
        name.style.setProperty('--nick', U.nameColor(u.fp));
        b.append(el('span', 'lobi-dot online'), name);
        if (u.owner) { const s = el('span', 'chan-owner', '★'); s.title = tr('Kanalın sahibi'); b.append(s); }
        kit.onMenu(b, () => kit.toggleMenu(u, li, b, address));
        li.append(b);
        return li;
      }));
    }

    function update(next) {
      const first = !info;
      info = next;
      if (first) {
        bar.append(info.owner
          ? kit.confirmBtn(tr('Kanalı sil'), async () => { const r = await call('delete', id); if (!r.ok) tell(r.error); })
          : btn(tr('Ayrıl'), 'ghost', leave));
        empty.textContent = info.owner
          ? tr('Kanal hazır. Genel odada birine sağ tıklayıp davet et.')
          : tr('Henüz mesaj yok. Yazarak başla.');
        log.setAttribute('aria-label', '#' + info.name);
      }
      about.textContent = (info.locked ? '🔒 ' : '') + (info.owner ? tr('Sahibi sensin') : info.locked ? tr('Şifreli kanal') : tr('Şifresiz kanal'));
      const on = info.users.length > 0;
      input.disabled = !on;
      send.disabled = !on;
      input.placeholder = on ? tr`#${info.name} kanalına yaz…` : tr('Bağlanıyor…');
      if (on) nick.button.textContent = me() ? me().name : '';
      info.history.forEach(addMessage);
      paintPeople(info.users);
    }

    function receive(m) {
      if (!info || !addMessage(m) || m.self) return;
      if (chat.channelVisible(id)) return;
      unread++;
      chat.channelsChanged();
      if (window.DCChatLook.get().sound && m.text && U.mentions(m.text, (me() || {}).name)) chat.buzz();
    }

    return {
      root, update, receive, addInfo, toEnd,
      info: () => info,
      unread: () => unread,
      read() { unread = 0; },
    };
  }

  // ---------- Davet kartı (sağ üstte ve zilde) ----------
  const cards = new Set();
  function inviteCard(invite, state) {
    const answer = (mark, label, cls, op) => {
      const b = btn(mark, cls + ' chan-answer', async () => {
        if (state.busy) return;
        state.busy = true;
        const r = await call(op, invite.id);
        state.busy = false;
        if (!r.ok) { state.error = r.error; showInvite(invite, state); return; }
        if (op === 'accept') { await refresh(); chat.showChannel(invite.id); }
      });
      b.title = label;
      b.setAttribute('aria-label', label);
      return b;
    };
    const card = el('article', 'an-card an-question unread');
    const main = el('div', 'an-main');
    const acts = el('div', 'an-acts');
    acts.append(answer('✓', tr('Kabul et ve kanala gir'), 'primary', 'accept'), answer('✕', tr('Reddet'), 'ghost', 'decline'));
    main.append(el('strong', '', tr('Kanal daveti')), el('span', 'an-snip', tr`${invite.from} seni #${invite.name} kanalına davet ediyor.`), acts);
    if (state.error) main.append(el('p', 'an-err', state.error));
    card.append(el('span', 'an-ico', '✉'), main);
    return card;
  }
  function showInvite(invite, state = { busy: false, error: '' }) {
    cards.add(invite.id);
    window.DCNotesUI.setExtra('davet:' + invite.id, () => inviteCard(invite, state));
  }
  function syncInvites(list) {
    for (const id of cards) {
      if (list.some((i) => i.id === id)) continue;
      cards.delete(id);
      window.DCNotesUI.setExtra('davet:' + id, null);
    }
    for (const invite of list) if (!cards.has(invite.id)) showInvite(invite);
  }

  // ---------- Kişi menüsündeki davet satırları ----------
  function inviteItems(u) {
    if (!kit.users().some((x) => x.fp === u.fp)) return []; // genel odada değilse davet ulaşmaz
    const mine = [...pages.values()].map((p) => p.info()).filter((c) => c.owner);
    if (!mine.length) return [{ label: tr('Davet et (önce kanal aç)'), run: () => { chat.showChannel('+'); start.focus(); } }];
    return mine.filter((c) => !c.users.some((x) => x.fp === u.fp)).map((c) => ({
      label: tr`Davet et: #${c.name}`,
      run: async () => {
        const r = await call('invite', c.id, u.fp);
        kit.note(r.ok ? tr`${u.name} davet edildi: #${c.name}` : r.error);
      },
    }));
  }

  async function join(name, password) {
    chat.showChannel('+');
    start.join.name.value = name;
    start.join.password.value = password;
    if (name) await start.join.submit(); else start.join.name.focus();
  }

  // ---------- Durum ----------
  async function refresh() {
    const s = await api.get().catch(() => null);
    if (!s || !s.channels) return;
    for (const c of s.channels.list) {
      if (!pages.has(c.id)) { const p = channelPage(c.id); pages.set(c.id, p); host.append(p.root); }
      pages.get(c.id).update(c);
    }
    for (const [id, p] of pages) if (!s.channels.list.some((c) => c.id === id)) drop(id, p);
    syncInvites(s.channels.invites);
    chat.channelsChanged();
  }
  function drop(id, page) {
    const open = chat.channelVisible(id);
    pages.delete(id);
    page.root.remove();
    if (open) chat.showChannel(null);
  }

  api.onEvent((ev) => {
    if (ev.type === 'channels' || ev.type === 'invites') refresh();
    else if (ev.type === 'channel-msg') { const p = pages.get(ev.id); if (p) p.receive(ev.msg); }
    else if (ev.type === 'channel-declined') { const p = pages.get(ev.id); if (p) p.addInfo(ev.name + tr(' daveti kabul etmedi')); }
    else if (ev.type === 'channel-gone' && ev.reason === 'deleted') kit.note(tr`#${ev.name} kanalı silindi.`);
    else if (ev.type === 'channel-note') kit.note(ev.text);
  });

  window.DCChannels = { inviteItems, join };
  chat.attachChannels({
    host(node) { host = node; start = startPage(); host.append(start.root); },
    tabs: () => [...pages].map(([id, p]) => ({ id, label: p.info().name, unread: p.unread() })),
    info: (id) => (pages.has(id) ? pages.get(id).info().users.length + tr(' kişi') : ''),
    show(id) {
      start.root.hidden = pages.has(id);
      for (const [key, p] of pages) p.root.hidden = key !== id;
      if (!pages.has(id)) return;
      pages.get(id).read();
    },
  });
  refresh();
})();
