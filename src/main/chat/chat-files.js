'use strict';
// Sohbette dosya: gönderen odanın sunucusuna HTTP ile yükler, odaya yalnız dosyanın adı ve boyutu duyurulur,
// isteyen kişi indirir. Dosyalar sunucuda diske yazılmaz; bellekte durur, yer dolunca en eskisi gider.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { tr } = require('../../shared/i18n');

const MB = 1024 * 1024;
const FILE_LIMITS = Object.freeze({ FILE: 10 * MB, TOTAL: 60 * MB, NAME: 100, UPLOAD_MS: 5 * 60 * 1000 });
const ROUTE = /^\/file(?:\/([0-9a-f]{32}))?$/;
const RESERVED_NAME = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

// Karşıdan gelen ad: yol, denetim ve yazı yönü karakterleri çıkar; Windows'ta geçerli bir dosya adı kalır.
function cleanFileName(raw) {
  const base = String(raw == null ? '' : raw).normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, '').split(/[\\/]/).pop();
  const safe = base.replace(/[<>:"|?*]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '');
  if (!safe) return 'dosya';
  const ext = path.extname(safe).slice(0, 12);
  const stem = Array.from(safe.slice(0, safe.length - path.extname(safe).length)).slice(0, FILE_LIMITS.NAME - ext.length).join('');
  return (RESERVED_NAME.test(safe) ? '_' : '') + stem + ext;
}

// Sunucu tarafı. findMember(key) -> kişi ya da null; findByName(ad) -> kişi ya da null; announce(dosya, kişiler ya da null)
function createFileStore({ findMember, findByName, announce, now, limits = FILE_LIMITS }) {
  const files = new Map(); // id -> { name, size, data, members } (members null ise odadaki herkes indirebilir)
  let total = 0;

  function reply(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body || {}));
  }

  function add(sender, target, name, data) {
    while (files.size && total + data.length > limits.TOTAL) {
      const [oldest, file] = files.entries().next().value;
      files.delete(oldest);
      total -= file.size;
    }
    const id = crypto.randomBytes(16).toString('hex');
    const members = target ? [sender, target] : null;
    files.set(id, { name, size: data.length, data, members });
    total += data.length;
    announce({ id, name, size: data.length, from: sender.name, to: target ? target.name : undefined, ts: now() }, members);
    return id;
  }

  function upload(req, res, sender) {
    const size = Number(req.headers['content-length']);
    if (!Number.isInteger(size) || size <= 0) return reply(res, 411);
    if (size > limits.FILE) return reply(res, 413);
    if (sender.uploading) return reply(res, 429);
    let name, target = null;
    try {
      name = cleanFileName(decodeURIComponent(req.headers['x-file-name'] || ''));
      if (req.headers['x-file-to']) target = findByName(decodeURIComponent(req.headers['x-file-to']));
    } catch (e) { return reply(res, 400); }
    if (req.headers['x-file-to'] && (!target || target === sender)) return reply(res, 404);
    sender.uploading = true;
    const chunks = [];
    req.setTimeout(limits.UPLOAD_MS, () => req.destroy());
    req.on('data', (chunk) => chunks.push(chunk)); // Node gövdeyi content-length'te keser
    req.on('close', () => { sender.uploading = false; });
    req.on('error', () => {});
    req.on('end', () => {
      if (!findMember(sender.key)) return reply(res, 401); // yükleme sürerken ayrıldı
      reply(res, 200, { id: add(sender, target, name, Buffer.concat(chunks)) });
    });
  }

  function download(res, member, id) {
    const file = files.get(id);
    if (!file || (file.members && !file.members.includes(member))) return reply(res, 404);
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': file.size, 'x-content-type-options': 'nosniff' });
    res.end(file.data);
  }

  // Her istek, girişte verilen oturum anahtarını taşır; tarayıcıdan gelen (Origin'li) istek kabul edilmez.
  function handle(req, res) {
    const route = ROUTE.exec(req.url);
    if (!route) return reply(res, 426);
    const member = req.headers.origin === undefined ? findMember(String(req.headers['x-dc-key'] || '')) : null;
    if (!member) return reply(res, 401);
    if (req.method === 'POST' && !route[1]) return upload(req, res, member);
    if (req.method === 'GET' && route[1]) return download(res, member, route[1]);
    return reply(res, 405);
  }

  function clear() {
    files.clear();
    total = 0;
  }

  return { handle, clear };
}

const STATUS_TEXT = {
  401: tr('Sohbete bağlı değilsin'),
  404: tr('Dosya artık yok ya da kişi odadan ayrıldı'),
  413: tr('Dosya çok büyük (en fazla 10 MB)'),
  429: tr('Önceki dosya hâlâ gönderiliyor'),
};

// İstemci tarafı: oda adresi (ws/wss) ile aynı sunucunun HTTP ucu.
async function request(fetchFn, wsUrl, sessionKey, route, options = {}) {
  const url = new URL(route, wsUrl.replace(/^ws/, 'http'));
  const res = await fetchFn(url.href, {
    ...options,
    headers: { ...options.headers, 'x-dc-key': sessionKey },
    redirect: 'error',
    signal: AbortSignal.timeout(FILE_LIMITS.UPLOAD_MS),
  });
  if (!res.ok) throw new Error(STATUS_TEXT[res.status] || tr('Dosya aktarılamadı'));
  return res;
}

async function uploadFile(fetchFn, wsUrl, sessionKey, { name, data, to }) {
  const headers = { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(cleanFileName(name)) };
  if (to) headers['x-file-to'] = encodeURIComponent(to);
  await request(fetchFn, wsUrl, sessionKey, '/file', { method: 'POST', headers, body: data });
}

async function downloadFile(fetchFn, wsUrl, sessionKey, { id, size }) {
  const res = await request(fetchFn, wsUrl, sessionKey, '/file/' + id);
  const chunks = [];
  let received = 0;
  for await (const chunk of res.body) {
    received += chunk.length;
    if (received > size) throw new Error(tr('Dosya aktarılamadı')); // duyurulandan büyük
    chunks.push(chunk);
  }
  if (received !== size) throw new Error(tr('Dosya aktarılamadı'));
  return Buffer.concat(chunks);
}

// Aynı adda dosya varsa üstüne yazmaz: "resim (2).png". Dönen: kaydedilen yol.
function saveDownload(dir, name, data) {
  const { name: stem, ext } = path.parse(cleanFileName(name));
  for (let i = 1; ; i++) {
    const file = path.join(dir, i === 1 ? stem + ext : `${stem} (${i})${ext}`);
    try {
      fs.writeFileSync(file, data, { flag: 'wx' });
      return file;
    } catch (e) {
      if (e.code !== 'EEXIST' || i === 1000) throw e;
    }
  }
}

module.exports = { saveDownload, FILE_LIMITS, cleanFileName, createFileStore, uploadFile, downloadFile };
