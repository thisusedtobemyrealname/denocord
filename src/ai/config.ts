import { parseDuration } from '../framework/utils/time.ts';

export interface AiConfig {
  apiKey: string;
  baseUrl: string;
  /** Models in priority order. OpenRouter falls through them on errors / rate limits. */
  models: string[];
  /** Display name used in prompts and as the default trigger word. */
  botName: string;
  /** Lowercase words that summon the bot without a mention (whole-word match). */
  triggerWords: string[];
  /** If non-empty, only reply in these channel ids (threads inherit their parent). */
  channelIds: string[];
  personaFile: string;
  historyLimit: number;
  maxTokens: number;
  temperature?: number;
  /** Sent as `reasoning_effort` when set, e.g. "none" to turn thinking off on Ollama. */
  reasoningEffort?: string;
  timeoutMs: number;
  userCooldownMs: number;
  userDailyLimit: number;
  serverDailyLimit: number;
  limitMessage: string;
  busyMessage: string;
  appUrl?: string;
  appTitle?: string;
}

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function int(name: string, fallback: number): number {
  const raw = Deno.env.get(name);
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer (got "${raw}").`);
  }
  return value;
}

function duration(name: string, fallback: string): number {
  const raw = Deno.env.get(name)?.trim() || fallback;
  if (raw === '0') {
    return 0;
  }
  const ms = parseDuration(raw);
  if (ms === null) {
    throw new Error(`${name} must be a duration like 5s, 2m or 0 (got "${raw}").`);
  }
  return ms;
}

/** Returns null when OPENROUTER_API_KEY is not set, i.e. AI chat is disabled. */
export function loadAiConfig(): AiConfig | null {
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')?.trim();
  if (!apiKey) {
    return null;
  }

  const botName = Deno.env.get('AI_BOT_NAME')?.trim() || 'Assistant';
  const temperatureRaw = Deno.env.get('AI_TEMPERATURE')?.trim();
  const temperature = temperatureRaw ? Number(temperatureRaw) : undefined;
  if (temperature !== undefined && !(temperature >= 0 && temperature <= 2)) {
    throw new Error('AI_TEMPERATURE must be between 0 and 2.');
  }

  const models = list(Deno.env.get('AI_MODELS'));

  return {
    apiKey,
    baseUrl: (Deno.env.get('OPENROUTER_BASE_URL')?.trim() || 'https://openrouter.ai/api/v1')
      .replace(/\/+$/, ''),
    models: models.length ? models : ['openrouter/free'],
    botName,
    triggerWords:
      (list(Deno.env.get('AI_TRIGGER_WORDS')).length
        ? list(Deno.env.get('AI_TRIGGER_WORDS'))
        : [botName]).map((word) => word.toLowerCase()),
    channelIds: list(Deno.env.get('AI_CHANNEL_IDS')),
    personaFile: Deno.env.get('AI_PERSONA_FILE')?.trim() || './src/ai/persona.md',
    historyLimit: Math.min(int('AI_HISTORY_LIMIT', 20), 100),
    maxTokens: int('AI_MAX_TOKENS', 800),
    temperature,
    reasoningEffort: Deno.env.get('AI_REASONING_EFFORT')?.trim() || undefined,
    timeoutMs: duration('AI_TIMEOUT', '25s'),
    userCooldownMs: duration('AI_USER_COOLDOWN', '5s'),
    userDailyLimit: int('AI_USER_DAILY_LIMIT', 35),
    serverDailyLimit: int('AI_SERVER_DAILY_LIMIT', 800),
    limitMessage: Deno.env.get('AI_LIMIT_MESSAGE')?.trim() ||
      "I've talked myself hoarse for today. Come find me tomorrow!",
    busyMessage: Deno.env.get('AI_BUSY_MESSAGE')?.trim() ||
      "I'm a little swamped right now. Try me again in a moment?",
    appUrl: Deno.env.get('OPENROUTER_APP_URL')?.trim() || undefined,
    appTitle: Deno.env.get('OPENROUTER_APP_TITLE')?.trim() || undefined,
  };
}
