import type { AiConfig } from './config.ts';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  content: string;
  /** The model OpenRouter actually used (useful with openrouter/free or fallbacks). */
  model: string;
  attempts: number;
}

export class ChatError extends Error {
  constructor(message: string, readonly status?: number, readonly retryable = false) {
    super(message);
    this.name = 'ChatError';
  }
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504, 529]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Some reasoning models leak <think> blocks into content. */
function cleanContent(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

async function requestOnce(config: AiConfig, messages: ChatMessage[]): Promise<ChatResult> {
  const controller = new AbortController();
  const timer = config.timeoutMs
    ? setTimeout(() => controller.abort(), config.timeoutMs)
    : undefined;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.apiKey}`,
    'Content-Type': 'application/json',
  };
  if (config.appUrl) headers['HTTP-Referer'] = config.appUrl;
  if (config.appTitle) headers['X-Title'] = config.appTitle;

  // A single model goes in `model`; several go in `models` so OpenRouter falls
  // through them in order when one is rate limited or down.
  const body: Record<string, unknown> = {
    messages,
    max_tokens: config.maxTokens,
    ...(config.models.length === 1 ? { model: config.models[0] } : { models: config.models }),
    ...(config.temperature !== undefined ? { temperature: config.temperature } : {}),
    ...(config.reasoningEffort ? { reasoning_effort: config.reasoningEffort } : {}),
  };

  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    const aborted = (error as Error)?.name === 'AbortError';
    throw new ChatError(aborted ? 'request timed out' : `network error: ${error}`, undefined, true);
  } finally {
    clearTimeout(timer);
  }

  const data = await response.json().catch(() => ({})) as {
    error?: { message?: string; code?: number };
    model?: string;
    choices?: Array<{ message?: { content?: string | null } }>;
  };

  // OpenRouter can return an error object with a 200 status (e.g. upstream provider failure).
  const status = data.error?.code ?? response.status;
  if (!response.ok || data.error) {
    const message = data.error?.message ?? response.statusText ?? 'unknown error';
    throw new ChatError(`HTTP ${status}: ${message}`, status, RETRYABLE_STATUS.has(status));
  }

  const content = cleanContent(data.choices?.[0]?.message?.content ?? '');
  if (!content) {
    // Empty replies happen with some free/reasoning models; worth one more try.
    throw new ChatError('model returned an empty reply', status, true);
  }

  return { content, model: data.model ?? 'unknown', attempts: 1 };
}

/** Calls OpenRouter, retrying once on rate limits, timeouts, 5xx and empty replies. */
export async function chatCompletion(
  config: AiConfig,
  messages: ChatMessage[],
): Promise<ChatResult> {
  try {
    return await requestOnce(config, messages);
  } catch (error) {
    if (!(error instanceof ChatError) || !error.retryable) {
      throw error;
    }
    console.warn(`[ai] attempt 1 failed (${error.message}); retrying once`);
    await sleep(1_500);
    const result = await requestOnce(config, messages);
    return { ...result, attempts: 2 };
  }
}
