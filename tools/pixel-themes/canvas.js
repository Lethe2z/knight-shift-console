'use strict';
// Piksel tema üreticisi: küçük piksel tuvali + indeksli PNG yazıcı (bağımlılık yok; yalnız node:zlib).
const zlib = require('node:zlib');

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const cs = Buffer.alloc(4); cs.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, cs]);
}

// Belirlenimci sahte rastgele (her üretimde aynı çıktı)
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Tuval {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Array(w * h).fill(null); }
  px(x, y, c) {
    x = Math.round(x); y = Math.round(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c;
  }
  al(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.d[y * this.w + x] : null; }
  kutu(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c); }
  // Dikey renk durakları arasında 4x4 Bayer taramalı geçiş: duraklar [[y, renk], ...]
  gecis(x, y, w, h, duraklar) {
    for (let j = y; j < y + h; j++) {
      let k = 0;
      while (k < duraklar.length - 2 && j >= duraklar[k + 1][0]) k++;
      const [y0, c0] = duraklar[k], [y1, c1] = duraklar[k + 1];
      const u = Math.min(1, Math.max(0, (j - y0) / (y1 - y0)));
      for (let i = x; i < x + w; i++) this.px(i, j, u > BAYER[(j & 3) * 4 + (i & 3)] ? c1 : c0);
    }
  }
  // Yoğunluğu 0..1 olan taramalı nokta
  tara(x, y, yogunluk, c) { if (yogunluk > BAYER[(y & 3) * 4 + (x & 3)]) this.px(x, y, c); }
  daire(cx, cy, r, f) {
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (i * i + j * j <= r * r + r * 0.6) { const c = typeof f === 'function' ? f(i, j) : f; if (c) this.px(cx + i, cy + j, c); }
    }
  }
  cizgi(x0, y0, x1, y1, c) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= n; i++) this.px(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c);
  }
  // Satır dizisi sprite'ı ('.' boş)
  sprite(x, y, satirlar, pal, ayna) {
    satirlar.forEach((s, j) => [...s].forEach((ch, i) => { if (pal[ch]) this.px(x + (ayna ? s.length - 1 - i : i), y + j, pal[ch]); }));
  }
  png() {
    const pal = [], map = new Map();
    const idx = Buffer.alloc((this.w + 1) * this.h);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const c = this.d[y * this.w + x] || '';
      if (!map.has(c)) { map.set(c, pal.length); pal.push(c); }
      idx[y * (this.w + 1) + 1 + x] = map.get(c);
    }
    if (pal.length > 256) throw new Error('palet 256 rengi aştı: ' + pal.length);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.w, 0); ihdr.writeUInt32BE(this.h, 4); ihdr[8] = 8; ihdr[9] = 3;
    const plte = Buffer.alloc(pal.length * 3), trns = Buffer.alloc(pal.length, 255);
    pal.forEach((c, i) => {
      if (!c) { trns[i] = 0; return; }
      const n = parseInt(c.slice(1, 7), 16);
      plte[i * 3] = n >> 16; plte[i * 3 + 1] = (n >> 8) & 255; plte[i * 3 + 2] = n & 255;
      if (c.length === 9) trns[i] = parseInt(c.slice(7), 16);
    });
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('PLTE', plte), chunk('tRNS', trns),
      chunk('IDAT', zlib.deflateSync(idx, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
    ]);
  }
  uri() { return 'url("data:image/png;base64,' + this.png().toString('base64') + '")'; }
}

module.exports = { Tuval, rng, BAYER };
