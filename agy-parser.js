'use strict';
/* Antigravity CLI (agy) stream-json ayrıştırıcı + argüman üretici. Yalnızca main.js (node) kullanır. */
const { summarizeInput } = require('./stream-parser');

// Gemini panelindeki aile düğmeleri -> agy model id öneki
const AGY_FAMILIES = {
  neon: 'gemini-4-neon',
  carbon: 'gemini-4-carbon',
  helium: 'gemini-helium',
  hydrogen: 'gemini-4-hydrogen',
};
const AGY_EFFORTS = ['low', 'medium', 'high', 'xhigh'];
// Değer '-' ile başlayamaz (bayrak sanılmasın).
const SAFE_AGY_MODEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const SAFE_AGY_CONV = /^[A-Za-z0-9][A-Za-z0-9._-]{3,127}$/;
const AUTH_RE = /Authentication required/i;

function isAuthRequired(text) {
  return typeof text === 'string' && AUTH_RE.test(text);
}

// Efor değerini agy'nin kabul ettiği kümeye indirger ('max' -> 'xhigh', bilinmeyen -> '').
function normEffort(e) {
  if (AGY_EFFORTS.includes(e)) return e;
  if (e === 'max') return 'xhigh';
  return '';
}

// Tek seferlik çağrının argümanları. Prompt, `-p` değeri olarak dizi elemanı geçer (shell yok).
// Aile seçiliyse model id'si aile+efordan üretilir (efor yoksa medium); Varsayılan/özel
// modelde efor --effort bayrağıyla verilir.
// agy --help '--' ayracını belgelemiyor; bu yüzden '-' ile başlayan prompt'a baştan bir boşluk eklenir.
function safePrompt(message) {
  const m = String(message == null ? '' : message);
  return m.startsWith('-') ? ' ' + m : m;
}

function buildAgyArgs(opts, conversationId) {
  const a = ['-p', safePrompt(opts.message), '--output-format', 'stream-json'];
  const model = String(opts.model || '');
  const effort = normEffort(opts.effort);

  if (Object.prototype.hasOwnProperty.call(AGY_FAMILIES, model)) {
    let eff = effort || 'medium';
    if (model === 'carbon' && eff === 'xhigh') eff = 'high'; // Carbon'da xhigh yok
    a.push('--model', `${AGY_FAMILIES[model]}-${eff}`);
  } else {
    if (model && SAFE_AGY_MODEL.test(model)) a.push('--model', model);
    if (effort) a.push('--effort', effort);
  }

  if (conversationId && SAFE_AGY_CONV.test(conversationId)) a.push('--conversation', conversationId);
  // Plan modu: agy --help: --mode (accept-edits, auto, plan). Yalnızca sabit 'plan' değeri geçer.
  const mode = opts.plan === true ? 'plan' : opts.mode;
  if (mode === 'plan' || mode === 'accept-edits' || mode === 'auto') a.push('--mode', mode);
  return a;
}

// Satır tamponu ile birlikte çalışan, durumlu ayrıştırıcı (aynı araç adımı bir kez kart olsun diye).
function createAgyParser() {
  const seenTools = new Set();
  let lastConv = null;

  function parseLine(line) {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch (e) {
      return [{ type: 'raw', text: line }];
    }
    if (!obj || typeof obj !== 'object') return [{ type: 'raw', text: String(line) }];

    const events = [];
    const conv =
      obj.conversation_id ||
      (obj.init && obj.init.conversation_id) ||
      (obj.step_update && obj.step_update.conversation_id) ||
      (obj.result && obj.result.conversation_id) ||
      null;
    if (conv && String(conv) !== lastConv) {
      lastConv = String(conv);
      events.push({ type: 'session', id: lastConv });
    }

    if (obj.event === 'step_update' && obj.step_update && typeof obj.step_update === 'object') {
      const su = obj.step_update;
      const stype = su.step_type;
      if (stype === 'agent_response') {
        if (typeof su.text_delta === 'string' && su.text_delta) {
          events.push({ type: 'text_delta', text: su.text_delta });
        }
      } else if (stype && stype !== 'user_input') {
        // Araç adımı: aynı step_index için yalnızca ilk görülmede kart üret.
        const key = su.step_index == null ? null : String(su.step_index);
        if (key === null || !seenTools.has(key)) {
          if (key !== null) seenTools.add(key);
          const name = su.tool_name || su.name || String(stype);
          const input = summarizeInput(su.tool_input != null ? su.tool_input : su.input != null ? su.input : su.args != null ? su.args : su.text_delta != null ? su.text_delta : '');
          events.push({ type: 'tool', name: String(name), input: input || '' });
        }
      }
    } else if (obj.event === 'result' && obj.result && typeof obj.result === 'object') {
      const r = obj.result;
      events.push({
        type: 'result',
        text: typeof r.response === 'string' ? r.response : '',
        // status yoksa hata sayma; yalnızca açıkça SUCCESS dışı ise kırmızı göster.
        isError: r.status !== undefined && r.status !== 'SUCCESS',
      });
    }
    return events;
  }

  return { parseLine };
}

module.exports = { createAgyParser, buildAgyArgs, isAuthRequired, AGY_FAMILIES, AGY_EFFORTS };
