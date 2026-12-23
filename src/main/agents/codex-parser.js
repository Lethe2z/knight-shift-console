'use strict';
/* Codex CLI (codex exec --json) ayrıştırıcı + argüman üretici. Yalnızca main.js (node) kullanır.
 * Gözlenen olaylar (codex 0.179.0, gerçek denemelerle doğrulandı):
 *   thread.started {thread_id}                       -> session
 *   turn.started                                     -> (tur başı; hata bayrağı sıfırlanır)
 *   item.started / item.completed {item:{type,...}}
 *       agent_message {text, phase}                  -> text (yalnızca completed; commentary atlanır)
 *       error {message, severity}                    -> raw (uyarı)
 *       tool_call {tool, id} ve diğer araç öğeleri   -> tool (kimliğe göre bir kez)
 *   error {message}                                  -> result (isError)
 *   turn.failed {error:{message}}                    -> result (isError), aynı turda zaten bildirildiyse atlanır
 *   turn.completed {usage}                           -> result (boş metin, isError değil)
 * Codex yanıtı parça parça akmaz; her agent_message tek bir text olayıdır.
 */
const { tr } = require('../../shared/i18n');
const { summarizeInput } = require('./claude-parser');

// Efor kümesi: model kısıtları providers.js içinde (renderer da kullanır); burada yalnızca düz küme.
const CODEX_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
// Uygulama GPT'yi yalnızca salt okunur ya da çalışma klasörüne yazabilen sandbox'ta çalıştırır
// ('danger-full-access' bilinçli olarak YOK; eklemek bir güvenlik kararıdır). Bilinmeyen değer 'read-only'a düşer.
const CODEX_SANDBOXES = ['read-only', 'workspace-write'];
// Konuşma (thread) kimliği: '-' ile başlayamaz (bayrak sanılmasın).
const SAFE_THREAD_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{3,127}$/;
// Model: '-' ile başlayamaz.
const SAFE_CODEX_MODEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
// Giriş yapılmamış ya da yetki reddi göstergeleri (kısa hata metinlerinde ve stderr'de aranır).
const AUTH_RE = /not logged in|please log ?in|codex login|log in again|unauthori[sz]ed|authentication required/i;

const isThreadId = (v) => typeof v === 'string' && SAFE_THREAD_ID.test(v);

function isAuthRequired(text) {
  return typeof text === 'string' && AUTH_RE.test(text);
}

// Codex argümanları. Prompt her zaman stdin'den gelir ('-' argümanı); shell yok, spawn dizi ile çağrılır.
//  - opts.threadId geçerliyse 'exec resume <id>' (resume'da -s / -C bayrakları yoktur: sandbox -c ile verilir).
//  - model '' ise -m eklenmez; efor geçerli değilse eklenmez (Codex varsayılanı geçerli olur).
//  - approval_policy=never: değer TOML olarak ayrıştırılamadığından ham metin olarak kalır ("never").
function buildCodexArgs(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  // 'danger-full-access' yalnızca açık izinle (fullAccess: true) geçer; yoksa eskisi gibi read-only'a düşer.
  const sandbox = CODEX_SANDBOXES.includes(o.sandbox) ? o.sandbox : (o.fullAccess === true && o.sandbox === 'danger-full-access' ? 'danger-full-access' : 'read-only');
  const resume = isThreadId(o.threadId);
  const a = resume ? ['exec', 'resume'] : ['exec'];
  a.push('--json', '--skip-git-repo-check');
  if (resume) a.push('-c', `sandbox_mode=${sandbox}`);
  else a.push('-s', sandbox);
  if (typeof o.model === 'string' && SAFE_CODEX_MODEL.test(o.model)) a.push('-m', o.model);
  if (CODEX_EFFORTS.includes(o.effort)) a.push('-c', `model_reasoning_effort=${o.effort}`);
  a.push('-c', 'approval_policy=never');
  // Windows: 'unelevated' = yönetici gerektirmeyen kısıtlı jeton sandbox'ı. Bu olmadan komutlar
  // "blocked by policy" ile reddedilir. ASLA 'elevated' kullanma: makineye yerel kullanıcı ve güvenlik duvarı kuralı kurar.
  a.push('-c', 'windows.sandbox=unelevated');
  if (!resume && typeof o.cwd === 'string' && o.cwd) a.push('-C', o.cwd);
  if (resume) a.push(o.threadId);
  a.push('-');
  return a;
}

const textOf = (v) => (typeof v === 'string' ? v.trim().slice(0, 1000) : '');

// Durumlu ayrıştırıcı: her süreç (tur) için yeni bir örnek kullanılır.
function createCodexParser() {
  const seenTools = new Set(); // araç öğesi kimlikleri (started + completed aynı kartı üretmesin)
  let turnErrorSent = false; // bir turda hata bir kez bildirilir (error ve turn.failed aynı metni taşır)

  function itemEvents(kind, it) {
    const t = typeof it.type === 'string' ? it.type : '';
    if (t === 'agent_message') {
      if (kind !== 'item.completed' || it.phase === 'commentary') return [];
      const text = typeof it.text === 'string' ? it.text : '';
      return text ? [{ type: 'text', text }] : [];
    }
    if (t === 'error') {
      if (kind !== 'item.completed') return [];
      const msg = textOf(it.message);
      return msg ? [{ type: 'raw', text: msg }] : [];
    }
    if (t === 'reasoning' || !t) return [];
    // Araç benzeri öğeler (tool_call, command_execution, file_change, ...): kimliğe göre bir kez.
    const key = it.id == null ? null : String(it.id);
    if (key !== null) {
      if (seenTools.has(key)) return [];
      seenTools.add(key);
    }
    const name = typeof it.tool === 'string' && it.tool ? it.tool : t;
    const input = summarizeInput(it.command != null ? it.command : it.input != null ? it.input : it.arguments != null ? it.arguments : '');
    return [{ type: 'tool', name: String(name), input: input || '' }];
  }

  function errorOnce(msg) {
    if (turnErrorSent) return [];
    turnErrorSent = true;
    return [{ type: 'result', text: msg || tr('Codex hatası'), isError: true }];
  }

  // Tek bir JSONL satırını normalize olaylara çevirir (çağıran try/catch ile sarar).
  function parseLine(line) {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch (e) {
      return [{ type: 'raw', text: line }];
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [{ type: 'raw', text: String(line) }];

    switch (obj.type) {
      case 'thread.started':
        return isThreadId(obj.thread_id) ? [{ type: 'session', id: obj.thread_id }] : [];
      case 'turn.started':
        turnErrorSent = false;
        return [];
      case 'item.started':
      case 'item.completed':
        return obj.item && typeof obj.item === 'object' ? itemEvents(obj.type, obj.item) : [];
      case 'error':
        return errorOnce(textOf(obj.message));
      case 'turn.failed':
        return errorOnce(textOf(obj.error && obj.error.message));
      case 'turn.completed': {
        const u = obj.usage && typeof obj.usage === 'object' ? obj.usage : null;
        const usage = u ? {
          input: Number(u.input_tokens) || 0,
          cached: Number(u.cached_input_tokens) || 0,
          output: Number(u.output_tokens) || 0,
          reasoning: Number(u.reasoning_output_tokens) || 0,
        } : null;
        return [{ type: 'result', text: '', isError: false, usage }];
      }
      default:
        return [];
    }
  }

  return { parseLine };
}

module.exports = { createCodexParser, buildCodexArgs, isAuthRequired, isThreadId, CODEX_EFFORTS, CODEX_SANDBOXES };
