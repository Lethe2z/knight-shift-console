/* Claude stream-json ayrıştırıcı. Yalnızca main.js (node) kullanır. */
const { tr } = require('../../shared/i18n');
(function (g) {
  const MAX_LINE_BUFFER = 5 * 1024 * 1024; // 5 MB

  // Satır tamponu. Tampon sınırı aşılırsa tampon boşaltılır ve onOverflow çağrılır.
  function createLineBuffer(opts) {
    const o = opts || {};
    const max = typeof o.max === 'number' && o.max > 0 ? o.max : MAX_LINE_BUFFER;
    let buf = '';
    return {
      push(chunk) {
        buf += String(chunk == null ? '' : chunk);
        if (buf.length > max) {
          buf = '';
          if (typeof o.onOverflow === 'function') o.onOverflow();
          return [];
        }
        const lines = buf.split(/\r?\n/);
        buf = lines.pop();
        return lines.filter((l) => l.trim() !== '');
      },
      flush() {
        const rest = buf;
        buf = '';
        return rest.trim() ? [rest] : [];
      },
    };
  }

  function summarizeInput(input) {
    if (!input || typeof input !== 'object') return String(input == null ? '' : input);
    for (const k of ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description']) {
      if (typeof input[k] === 'string') return input[k];
    }
    try {
      return JSON.stringify(input);
    } catch (e) {
      return '';
    }
  }

  // Tek bir stream-json satırını normalize olaylara çevirir.
  function parseClaudeLine(line) {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch (e) {
      return [{ type: 'raw', text: line }];
    }
    if (!obj || typeof obj !== 'object') return [{ type: 'raw', text: String(line) }];

    const events = [];
    if (obj.session_id) events.push({ type: 'session', id: String(obj.session_id) });

    switch (obj.type) {
      case 'stream_event': {
        const ev = obj.event && typeof obj.event === 'object' ? obj.event : {};
        if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') {
          events.push({ type: 'text_delta', text: typeof ev.delta.text === 'string' ? ev.delta.text : '' });
        }
        break;
      }
      case 'assistant': {
        const content = obj.message && typeof obj.message === 'object' ? obj.message.content : null;
        if (!Array.isArray(content)) break;
        for (const b of content) {
          if (!b || typeof b !== 'object') continue;
          if (b.type === 'text' && typeof b.text === 'string' && b.text) {
            events.push({ type: 'text', text: b.text });
          } else if (b.type === 'tool_use') {
            events.push({ type: 'tool', name: typeof b.name === 'string' ? b.name : tr('araç'), input: summarizeInput(b.input) });
          }
        }
        break;
      }
      case 'result':
        events.push({
          type: 'result',
          text: typeof obj.result === 'string' ? obj.result : '',
          isError: !!obj.is_error,
          cost: obj.total_cost_usd,
          // Claude'un izin yüzünden yapamadığı araç çağrıları (yapısal veri; metin tahmini değil)
          denials: (Array.isArray(obj.permission_denials) ? obj.permission_denials : []).slice(0, 50)
            .filter((d) => d && typeof d.tool_name === 'string').map((d) => ({ name: d.tool_name, input: summarizeInput(d.tool_input) })),
        });
        break;
      default:
        break;
    }
    return events;
  }

  const api = { createLineBuffer, parseClaudeLine, summarizeInput, MAX_LINE_BUFFER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.StreamParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
