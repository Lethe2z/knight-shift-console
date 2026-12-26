'use strict';
// Sohbette ek: yapıştırma, sürükleme, dosya seçme ve ses kaydı; gelen dosyanın sohbetteki kartı.
// DCChatAttach.create({ api, log, composer, input, target, say }) -> { hasPending, sendPending, card }
(function () {
  const MAX_BYTES = 10 * 1024 * 1024;
  const MAX_RECORD_MS = 5 * 60 * 1000;
  // Önizleme yalnız dosyanın ilk baytları bu türlerden birine uyuyorsa açılır; ad ve uzantıya güvenilmez.
  const SIGNATURES = [
    ['image/png', /^\x89PNG/], ['image/jpeg', /^\xff\xd8\xff/], ['image/gif', /^GIF8/], ['image/webp', /^RIFF.{4}WEBP/s],
    ['audio/webm', /^\x1a\x45\xdf\xa3/], ['audio/ogg', /^OggS/], ['audio/mpeg', /^(ID3|\xff[\xfb\xf3\xf2])/],
    ['audio/wav', /^RIFF.{4}WAVE/s], ['audio/mp4', /^.{4}ftyp/s],
  ];
  const PREVIEW_NAME = /\.(png|jpe?g|gif|webp|webm|ogg|mp3|wav|m4a)$/i;

  function sizeText(bytes) {
    return bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (bytes / 1024 / 1024).toFixed(1) + ' MB';
  }

  function mediaType(bytes) {
    const head = String.fromCharCode(...bytes.slice(0, 16));
    const hit = SIGNATURES.find(([, signature]) => signature.test(head));
    return hit ? hit[0] : null;
  }

  function toBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }

  function button(text, label, onClick) {
    const b = el('button', 'chat-attbtn', text);
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.addEventListener('click', onClick);
    return b;
  }

  function media(bytes, type) {
    const node = el(type.startsWith('image/') ? 'img' : 'audio', 'chat-media');
    node.src = URL.createObjectURL(new Blob([bytes], { type }));
    if (node.tagName === 'AUDIO') node.controls = true;
    return node;
  }

  function create({ api, log, composer, input, target, say }) {
    let pending = []; // gönderilmeyi bekleyen File'lar
    let recorder = null;

    const tray = el('div', 'chat-tray');
    tray.hidden = true;
    const picker = el('input');
    picker.type = 'file';
    picker.multiple = true;
    picker.hidden = true;
    picker.addEventListener('change', () => { add(picker.files); picker.value = ''; });
    const record = button('🎤', tr('Ses kaydet'), () => (recorder ? recorder.stop() : startRecording()));
    composer.prepend(tray, picker, button('📎', tr('Dosya ekle'), () => picker.click()), record);

    function paintTray() {
      tray.hidden = !pending.length;
      tray.replaceChildren(...pending.map((file) => {
        const chip = el('span', 'chat-chip', `${file.name} · ${sizeText(file.size)}`);
        chip.append(button('✕', tr('Kaldır'), () => { pending = pending.filter((f) => f !== file); paintTray(); }));
        return chip;
      }));
    }

    function add(files) {
      for (const file of files) {
        if (file.size > MAX_BYTES) say(tr('Dosya çok büyük (en fazla 10 MB)'));
        else if (!file.size) say(tr('Dosya boş'));
        else pending.push(file);
      }
      paintTray();
      input.focus();
    }

    input.addEventListener('paste', (e) => {
      if (!e.clipboardData.files.length) return;
      e.preventDefault();
      add(e.clipboardData.files);
    });
    for (const zone of [log, composer]) {
      zone.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
      zone.addEventListener('drop', (e) => { if (e.dataTransfer.files.length) { e.preventDefault(); add(e.dataTransfer.files); } });
    }

    async function startRecording() {
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { return say(tr('Mikrofon açılamadı')); }
      const chunks = [];
      const webm = MediaRecorder.isTypeSupported('audio/webm'); // Safari motorunun eski sürümleri yalnız m4a yazar
      const type = webm ? 'audio/webm' : 'audio/mp4';
      recorder = new MediaRecorder(stream, { mimeType: type });
      const limit = setTimeout(() => recorder.stop(), MAX_RECORD_MS);
      recorder.addEventListener('dataavailable', (e) => chunks.push(e.data));
      recorder.addEventListener('stop', () => {
        clearTimeout(limit);
        stream.getTracks().forEach((track) => track.stop());
        recorder = null;
        record.textContent = '🎤';
        record.classList.remove('on');
        say('');
        add([new File(chunks, tr('ses') + (webm ? '.webm' : '.m4a'), { type })]);
      });
      recorder.start();
      record.textContent = '⏹';
      record.classList.add('on');
      say(tr('Kaydediliyor… bitirmek için ⏹ düğmesine bas.'));
    }

    // Bekleyenleri sırayla gönderir; hata olursa kalanlar tepside durur. Dönen: hepsi gitti mi
    async function sendPending() {
      const to = target();
      while (pending.length) {
        const file = pending[0];
        say(tr`Gönderiliyor: ${file.name}`);
        const r = await api.sendFile({ name: file.name, to, data: await toBase64(file) });
        if (!r || !r.ok) { say((r && r.error) || tr('Dosya aktarılamadı')); return false; }
        pending = pending.filter((f) => f !== file);
        paintTray();
      }
      say('');
      return true;
    }

    // Sohbet satırındaki kart. Başkasının dosyası ancak Göster ya da Kaydet deyince iner; kendi resmin hemen görünür.
    function card(file, own) {
      const box = el('span', 'chat-file');
      box.append(el('span', 'chat-filename', `📎 ${file.name} · ${sizeText(file.size)}`));
      const run = (b, work) => async () => {
        b.disabled = true;
        const r = await work().catch(() => null);
        b.disabled = false;
        if (!r || !r.ok) say((r && r.error) || tr('Dosya aktarılamadı'));
        return r;
      };
      if (file.view) box.append(file.view);
      else if (PREVIEW_NAME.test(file.name)) {
        const show = button(tr('Göster'), tr('Göster'), async () => {
          const r = await run(show, () => api.getFile(file.id))();
          if (!r || !r.ok) return;
          const type = mediaType(r.data);
          if (!type) return say(tr('Bu dosya önizlenemiyor; Kaydet ile indir.'));
          file.view = media(r.data, type); // satır yeniden çizilince de kalır
          show.replaceWith(file.view);
        });
        box.append(show);
        if (own) show.click();
      }
      const save = button(tr('Kaydet'), tr('Kaydet'), async () => {
        const r = await run(save, () => api.saveFile(file.id))();
        if (r && r.ok) say(tr`İndirilenler klasörüne kaydedildi: ${r.name}`);
      });
      box.append(save);
      return box;
    }

    return { hasPending: () => pending.length > 0, sendPending, card };
  }

  window.DCChatAttach = { create, sizeText, mediaType };
})();
