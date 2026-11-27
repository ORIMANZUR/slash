import { config } from '../config.ts';

/**
 * Talks to any OpenAI-compatible chat API (POST {AI_BASE_URL}/chat/completions).
 *
 *   streamChat()  yields the reply as it's written (used to write sections)
 *   chat()        returns the whole reply (used for short checks)
 *
 * Two things keep it reliable under load:
 *   1. A queue: at most AI_MAX_CONCURRENT calls run at once, the rest wait their turn.
 *      A page writes all its sections at the same moment, and providers refuse big bursts.
 *   2. Retries: a "busy" answer (HTTP 429 or 503) is retried up to 3 times, a little later each time.
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOptions {
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  /** Overrides AI_REASONING_EFFORT for this call (only sent to providers that use it). */
  reasoningEffort?: string;
}

/** What streamChat yields: pieces of text, then why it stopped, then the token count. */
export interface StreamEvent {
  text?: string;
  finishReason?: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

const RETRY_DELAYS_MS = [600, 1500, 3000];

export async function* streamChat(messages: ChatMessage[], options: ChatOptions = {}): AsyncGenerator<StreamEvent> {
  const release = await waitForTurn(options.signal);
  try {
    const response = await send(requestBody(messages, options, true), options.signal);
    if (!response.ok || !response.body) throw await httpError(response);
    yield* readServerSentEvents(response.body);
  } finally {
    release();
  }
}

export async function chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
  const release = await waitForTurn(options.signal);
  try {
    const response = await send(requestBody(messages, options, false), options.signal);
    if (!response.ok) throw await httpError(response);
    const json: any = await response.json();
    return json.choices?.[0]?.message?.content ?? '';
  } finally {
    release();
  }
}

// ── The request ──────────────────────────────────────────────────────────────

function requestBody(messages: ChatMessage[], options: ChatOptions, stream: boolean): string {
  const effort = config.ai.reasoningEffort ? (options.reasoningEffort ?? config.ai.reasoningEffort) : undefined;
  return JSON.stringify({
    model: config.ai.model,
    messages,
    stream,
    max_tokens: options.maxTokens ?? 4000,
    temperature: options.temperature ?? 0.7,
    ...(effort ? { reasoning_effort: effort } : {}),
  });
}

/** POST the request. A "busy" answer is retried after a short wait; anything else is returned as it is. */
async function send(body: string, signal?: AbortSignal): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${config.ai.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.ai.apiKey}`, 'Content-Type': 'application/json' },
      body,
      signal,
    });
    const busy = response.status === 429 || response.status === 503;
    if (!busy || attempt >= RETRY_DELAYS_MS.length) return response;
    await response.body?.cancel().catch(() => {});
    await sleep(retryDelay(response, attempt), signal);
  }
}

/** The provider's Retry-After when it gives a short one, otherwise our own backoff (with a little jitter). */
function retryDelay(response: Response, attempt: number): number {
  const retryAfterSeconds = Number(response.headers.get('retry-after'));
  if (retryAfterSeconds > 0 && retryAfterSeconds < 10) return retryAfterSeconds * 1000;
  return RETRY_DELAYS_MS[attempt] + Math.random() * 400;
}

async function httpError(response: Response): Promise<Error> {
  const detail = (await response.text().catch(() => '')).slice(0, 300);
  return new Error(`AI provider HTTP ${response.status}: ${detail}`);
}

// ── The streamed reply ───────────────────────────────────────────────────────

/** Read an OpenAI-style stream: lines of `data: {json}`, ending with `data: [DONE]`. */
async function* readServerSentEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      let lineEnd: number;
      while ((lineEnd = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, lineEnd).trim();
        buffer = buffer.slice(lineEnd + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        const event = parseEvent(data);
        if (event) yield event;
      }
    }
  } finally {
    reader.cancel().catch(() => {}); // the caller stopped early (a retry, or the visitor left): close the connection
  }
}

function parseEvent(data: string): StreamEvent | null {
  let json: any;
  try {
    json = JSON.parse(data);
  } catch {
    return null;
  }
  if (json.error) throw new Error(`AI provider stream error: ${JSON.stringify(json.error).slice(0, 300)}`);
  const choice = json.choices?.[0];
  return { text: choice?.delta?.content || undefined, finishReason: choice?.finish_reason || undefined, usage: json.usage || undefined };
}

// ── The queue ────────────────────────────────────────────────────────────────

let running = 0;
const waiting: Array<() => void> = [];

/** Wait until fewer than AI_MAX_CONCURRENT calls are running. Returns the function that frees the turn. */
async function waitForTurn(signal?: AbortSignal): Promise<() => void> {
  if (running >= Math.max(1, config.ai.maxConcurrent)) await joinQueue(signal);
  running++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    running--;
    waiting.shift()?.();
  };
}

function joinQueue(signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const myTurn = () => {
      signal?.removeEventListener('abort', leave);
      resolve();
    };
    const leave = () => {
      const index = waiting.indexOf(myTurn);
      if (index >= 0) waiting.splice(index, 1);
      reject(abortError());
    };
    signal?.addEventListener('abort', leave, { once: true });
    waiting.push(myTurn);
  });
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);
    const stop = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener('abort', stop, { once: true });
  });
}

function abortError(): Error {
  return Object.assign(new Error('aborted'), { name: 'AbortError' });
}
