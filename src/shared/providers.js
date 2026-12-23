'use strict';
// Sağlayıcı kataloğu (düz veri + saf yardımcılar). Hem ana süreç (node) hem renderer (window.DCProviders) kullanır.
// Yuvalar ('left', 'right') bağımsızdır; her yuvada bir sağlayıcı seçilir: claude, gemini (agy) ya da gpt (Codex CLI).
// Modeller ve eforlar [değer, etiket] çiftleridir; değer '' = Varsayılan.
(function (g) {
  const SLOTS = ['left', 'right'];
  const SLOT_LABEL = { left: tr('sol'), right: tr('sağ') };
  // Yuva boşken sağlayıcı ilk kez seçilmemişse kullanılan başlangıç değerleri (eski iki panel düzeninin karşılığı).
  const DEFAULT_PROVIDER = { left: 'claude', right: 'gemini' };
  // Eski panel kimliklerinden (claude/gemini) yuvaya ve sağlayıcıya geçiş.
  const LEGACY_PANEL = { claude: 'left', gemini: 'right' };

  const EFFORT_ALL = [['low', tr('Düşük')], ['medium', tr('Orta')], ['high', tr('Yüksek')], ['xhigh', tr('Çok yüksek')], ['max', tr('Maks')]];
  const CLAUDE_MODELS = [['', tr('Varsayılan')], ['sonnet', 'Sonnet'], ['opus', 'Opus'], ['haiku', 'Haiku']];
  const GEMINI_MODELS = [['', tr('Varsayılan')], ['neon', 'Neon'], ['carbon', 'Carbon'], ['helium', 'Helium'], ['hydrogen', 'Hydrogen'], ['__custom__', tr('Özel…')]];
  const GPT_IDS = [
    'gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6-astra',
    'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-5.6-sol',
    'gpt-6.1-terra', 'gpt-5.6-terra',
    'gpt-6-luna', 'gpt-5.6-luna',
    'gpt-5.5',
  ];
  const GPT_MODELS = [['', tr('Varsayılan')], ...GPT_IDS.map((m) => [m, m])];

  // Efor kümeleri (değer listesi). Gemini (agy) 'max' kabul etmez.
  const GEMINI_EFFORT_IDS = ['low', 'medium', 'high', 'xhigh'];
  const GPT_EFFORT_IDS = ['low', 'medium', 'high', 'xhigh'];
  const GPT_LUNA_EXTRA = ['max']; // luna ailesi (gpt-6-luna, gpt-5.6-luna) yalnızca bunu ekler
  const label = (pairs, v) => (pairs.find(([x]) => x === v) || [v, v])[1];
  const eff = (ids) => ids.map((v) => [v, label(EFFORT_ALL, v)]);

  const PROVIDERS = {
    claude: {
      id: 'claude',
      label: 'Claude',
      cli: 'claude',
      models: CLAUDE_MODELS,
      efforts: EFFORT_ALL,
    },
    gemini: {
      id: 'gemini',
      label: 'Gemini',
      cli: 'agy',
      models: GEMINI_MODELS,
      efforts: eff(GEMINI_EFFORT_IDS),
    },
    gpt: {
      id: 'gpt',
      label: 'GPT',
      cli: 'codex',
      models: GPT_MODELS,
      efforts: eff([...GPT_EFFORT_IDS, ...GPT_LUNA_EXTRA]),
    },
  };
  const PROVIDER_IDS = Object.keys(PROVIDERS);

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isProvider = (id) => typeof id === 'string' && has(PROVIDERS, id);
  const isSlot = (id) => SLOTS.includes(id);
  const getProvider = (id) => (isProvider(id) ? PROVIDERS[id] : null);

  // Sağlayıcının model değerleri (Varsayılan '' dahil). Geçersiz sağlayıcıda [].
  function modelIds(provider) {
    const p = getProvider(provider);
    return p ? p.models.map(([v]) => v) : [];
  }

  // Model geçerli mi? '' (Varsayılan) her zaman geçerli. GPT beyaz listeyle sınırlıdır; diğerleri düzen biçimine bakar.
  const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
  function isValidModel(provider, model) {
    if (model === '' || model === undefined || model === null) return true;
    if (typeof model !== 'string') return false;
    if (provider === 'gpt') return GPT_IDS.includes(model);
    if (provider === 'claude') return ['sonnet', 'opus', 'haiku'].includes(model);
    if (provider === 'gemini') return model === '__custom__' ? false : MODEL_RE.test(model);
    return false;
  }

  // Modele göre geçerli efor değerleri (sıralı). Model bilinmiyorsa/Varsayılan ise sağlayıcının genel kümesi.
  function effortsFor(provider, model) {
    if (provider === 'claude') return EFFORT_ALL.map(([v]) => v);
    if (provider === 'gemini') return GEMINI_EFFORT_IDS.slice();
    if (provider === 'gpt') {
      if (model === 'gpt-5.5') return GPT_EFFORT_IDS.slice();
      if (typeof model === 'string' && /-luna$/.test(model)) return [...GPT_EFFORT_IDS, ...GPT_LUNA_EXTRA];
      return GPT_EFFORT_IDS.slice();
    }
    return [];
  }

  // Gönderme isteğinin model/efor doğrulaması. GPT'de model beyaz listedir (geçersizse {error}); efor modele göre süzülür.
  // Claude ve Gemini'de eski davranış korunur: efor/model olduğu gibi döner (main.js kendi kısıtlarını uygular).
  function normalizeChoice(provider, model, effort) {
    if (provider === 'gpt') {
      const m = model === undefined || model === null ? '' : model;
      if (!isValidModel('gpt', m)) return { error: tr('Geçersiz GPT modeli: ') + String(m) };
      return { model: m, effort: effortsFor('gpt', m).includes(effort) ? effort : '' };
    }
    return { model, effort };
  }

  // Bildirim başlığı: "<Sağlayıcı adı> (sol/sağ)", ör. "Claude (sol)".
  function slotTitle(slot, provider) {
    const p = getProvider(provider);
    return `${p ? p.label : String(provider)} (${SLOT_LABEL[slot] || String(slot)})`;
  }

  const api = {
    SLOTS,
    SLOT_LABEL,
    DEFAULT_PROVIDER,
    LEGACY_PANEL,
    PROVIDERS,
    PROVIDER_IDS,
    GPT_MODEL_IDS: GPT_IDS,
    isProvider,
    isSlot,
    getProvider,
    modelIds,
    isValidModel,
    effortsFor,
    normalizeChoice,
    slotTitle,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCProviders = api;
})(typeof window !== 'undefined' ? window : globalThis);
