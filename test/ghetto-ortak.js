'use strict';
// ghetto figür testlerinin ortak sahte bağlamı ve DOM'u (test dosyalarından çağrılır).
function sahteCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000', globalAlpha: 1, imageSmoothingEnabled: true, rec,
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle, a: ctx.globalAlpha }); },
    clearRect: () => { rec.length = 0; },
  };
  return ctx;
}
function sahteOrtam(o = {}) {
  const pending = new Map(), regs = new Map(); let no = 1;
  const body = {
    children: [],
    appendChild(el) { this.children.push(el); el.parentNode = this; },
    removeChild(el) { this.children = this.children.filter((c) => c !== el); el.parentNode = null; },
  };
  const doc = {
    hidden: false, body, getElementById: () => null, addEventListener() {},
    createElement() {
      const ctx = sahteCtx();
      return { style: {}, attrs: {}, parentNode: null, ctx, setAttribute(k, v) { this.attrs[k] = String(v); }, getContext: () => ctx, remove() { if (this.parentNode) this.parentNode.removeChild(this); } };
    },
  };
  const env = {
    doc, win: { innerWidth: 1400, innerHeight: 850, addEventListener() {} },
    raf: (fn) => { const id = no++; pending.set(id, fn); return id; }, caf: (id) => { pending.delete(id); },
    ML: { register(id, kind, api) { regs.set(id, { kind, api }); return () => regs.delete(id); } },
    now: () => 1000, reduced: () => !!o.reduced, lowGfx: () => !!o.low,
  };
  return { env, pending, regs, body };
}
module.exports = { sahteCtx, sahteOrtam };
