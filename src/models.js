import { InvalidRequestError } from './errors.js';

export const FALLBACK_MODELS = [
  {
    id: 'gpt-6-luna',
    name: 'GPT-6 Luna',
    provider: 'openai',
    label: 'EVERYDAY_USE',
    supportsImageUpload: true,
    supportedReasoningEffort: ['none', 'low'],
    entityHasAccess: true,
  },
  {
    id: 'gpt-5.4-mini',
    name: 'GPT-5.4 mini',
    provider: 'openai',
    label: 'USES_LIMITS_FASTER',
    supportsImageUpload: true,
    supportedReasoningEffort: ['none', 'low'],
    entityHasAccess: true,
  },
  {
    id: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5',
    provider: 'anthropic',
    label: 'USES_LIMITS_FASTER',
    supportsImageUpload: true,
    supportedReasoningEffort: ['none', 'low'],
    entityHasAccess: true,
  },
  {
    id: 'mistral-small-2603',
    name: 'Mistral Small 4',
    provider: 'mistral',
    label: null,
    supportsImageUpload: false,
    supportedReasoningEffort: [],
    entityHasAccess: true,
  },
  {
    id: 'tinfoil/gpt-oss-120b',
    name: 'gpt-oss 120B',
    provider: 'tinfoil',
    label: null,
    supportsImageUpload: false,
    supportedReasoningEffort: ['low'],
    entityHasAccess: true,
  },
  {
    id: 'tinfoil/gemma4-31b',
    name: 'Gemma 4 31B',
    provider: 'tinfoil',
    label: null,
    supportsImageUpload: true,
    supportedReasoningEffort: ['none', 'low'],
    entityHasAccess: true,
  },
];

export const ALIASES = {
  duck: 'gpt-6-luna',
  gpt: 'gpt-6-luna',
  luna: 'gpt-6-luna',
  'gpt-6': 'gpt-6-luna',
  'gpt-5': 'gpt-5.4-mini',
  'gpt-5-mini': 'gpt-5.4-mini',
  'gpt-5.4': 'gpt-5.4-mini',
  mini: 'gpt-5.4-mini',
  claude: 'claude-haiku-5-5',
  haiku: 'claude-haiku-5-5',
  'claude-haiku': 'claude-haiku-5-5',
  mistral: 'mistral-small-2603',
  'mistral-small': 'mistral-small-2603',
  'gpt-oss': 'tinfoil/gpt-oss-120b',
  'gpt-oss-120b': 'tinfoil/gpt-oss-120b',
  oss: 'tinfoil/gpt-oss-120b',
  gemma: 'tinfoil/gemma4-31b',
  'gemma-4': 'tinfoil/gemma4-31b',
  gemma4: 'tinfoil/gemma4-31b',
};

export const RESTRICTED_MODELS = new Set([
  'gpt-6.1-terra',
  'gpt-6.2-sol',
  'claude-sonnet-5-5',
  'claude-opus-5-5',
]);

export function normalizeModel(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return null;
  return {
    id: raw.id,
    name: raw.name || raw.modelShortName || raw.id,
    provider: raw.provider || 'unknown',
    label: raw.label ?? null,
    supportsImageUpload: raw.supportsImageUpload !== false,
    supportedReasoningEffort: Array.isArray(raw.supportedReasoningEffort)
      ? raw.supportedReasoningEffort.filter((x) => typeof x === 'string')
      : [],
    entityHasAccess: raw.entityHasAccess !== false,
  };
}

export function normalizeLiveModels(payload) {
  const list = Array.isArray(payload?.models) ? payload.models : Array.isArray(payload) ? payload : [];
  const models = list.map(normalizeModel).filter(Boolean);
  const accessible = models.filter((m) => m.entityHasAccess);
  return accessible.length > 0 ? accessible : [];
}

export function modelEntries(models) {
  const canonical = models.map((m) => ({
    id: m.id,
    object: 'model',
    created: 0,
    owned_by: 'duck.ai',
    name: m.name,
    provider: m.provider,
    capabilities: {
      vision: Boolean(m.supportsImageUpload),
      reasoning: m.supportedReasoningEffort,
      tools: true,
    },
  }));
  const validIds = new Set(models.map((m) => m.id));
  const aliases = Object.entries(ALIASES)
    .filter(([alias, target]) => validIds.has(target) && !validIds.has(alias))
    .map(([alias, target]) => ({
      id: alias,
      object: 'model',
      created: 0,
      owned_by: 'ducklocal',
      root: target,
    }));
  return [...canonical, ...aliases];
}

function findModel(models, id) {
  return models.find((m) => m.id === id) || models.find((m) => m.id.toLowerCase() === id.toLowerCase()) || null;
}

export function resolveModelId(requested, { models = FALLBACK_MODELS, defaultModel = 'gpt-6-luna', allowClaudeFallback = false } = {}) {
  let input = typeof requested === 'string' ? requested.trim() : '';
  if (!input) input = defaultModel;
  input = input.replace(/^(ducklocal|duck\.ai)\//i, '').trim();
  if (!input) input = defaultModel;

  const lower = input.toLowerCase();
  const defaultInfo = findModel(models, defaultModel) || findModel(FALLBACK_MODELS, defaultModel) || models[0] || FALLBACK_MODELS[0];
  const defaultId = defaultInfo?.id || 'gpt-6-luna';

  if (ALIASES[lower]) {
    const target = ALIASES[lower];
    if (findModel(models, target)) return findModel(models, target).id;
    if (findModel(FALLBACK_MODELS, target)) return target;
  }

  const direct = findModel(models, input);
  if (direct) return direct.id;

  // Claude Code sends Claude model names (claude-sonnet-4-5, claude-opus-4-1,
  // ...). On the Anthropic-compatible endpoint, map any Claude name the free
  // tier does not serve to the free Claude Haiku model instead of failing.
  if (allowClaudeFallback && /^claude/i.test(input)) {
    const haiku = findModel(models, 'claude-haiku-5-5') || findModel(FALLBACK_MODELS, 'claude-haiku-5-5');
    if (haiku) return haiku.id;
    return defaultId;
  }

  if (RESTRICTED_MODELS.has(input)) {
    throw new InvalidRequestError(
      `Model "${input}" is not available on the Duck.ai free tier. Available models: ${models.map((m) => m.id).join(', ')}`,
      'model',
      'model_not_available',
    );
  }

  throw new InvalidRequestError(
    `Unknown model "${input}". Available models: ${models.map((m) => m.id).join(', ')}`,
    'model',
    'model_not_found',
  );
}

function normalizeEffort(requested) {
  const value = String(requested ?? '').trim().toLowerCase();
  if (!value || value === 'none' || value === 'off' || value === 'disabled') return 'none';
  if (['minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(value)) return 'low';
  throw new InvalidRequestError(`reasoning_effort "${requested}" is not valid (use none, minimal, low, medium, high or xhigh)`, 'reasoning_effort');
}

export function effortForModel(modelInfo, requested) {
  const wanted = normalizeEffort(requested);
  const supported = modelInfo?.supportedReasoningEffort ?? [];
  if (!supported.length) return 'none';
  if (supported.includes(wanted)) return wanted;
  if (wanted !== 'none' && supported.includes('low')) return 'low';
  if (supported.includes('none')) return 'none';
  return supported[0] || 'none';
}
