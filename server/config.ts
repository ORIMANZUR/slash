/**
 * Every setting that comes from environment variables, in one place.
 * Copy .env.example to .env to set them locally. Only the AI key matters to get started:
 * everything else turns on an optional feature.
 */
loadDotEnv();

const CEREBRAS = 'https://api.cerebras.ai/v1';

export const config = {
  port: Number(read('PORT', '3000')),

  /** Any OpenAI-compatible chat API: Cerebras, OpenAI, Groq, OpenRouter, Together, a local Ollama… */
  ai: {
    baseUrl: read('AI_BASE_URL', CEREBRAS).replace(/\/$/, ''),
    apiKey: read('AI_API_KEY'),
    model: read('AI_MODEL', 'qwen-3.8-27b'),
    /** Sent as `reasoning_effort` when set. Cerebras' Qwen is fastest with 'none', so that's its default. */
    reasoningEffort: read('AI_REASONING_EFFORT', read('AI_BASE_URL', CEREBRAS) === CEREBRAS ? 'none' : ''),
    /** At most this many AI calls run at once; the rest wait their turn. */
    maxConcurrent: Number(read('AI_MAX_CONCURRENT', '6')),
    /** '1': a built-in stand-in that needs no key. 'error': a stand-in that always fails (for testing fallbacks). */
    mock: read('AI_MOCK'),
  },

  /** Google One Tap sign-in (optional). */
  googleClientId: read('GOOGLE_CLIENT_ID'),

  /** Optional lookup sources. Each one runs only when its key is set. */
  keys: {
    rb2b: read('RB2B_API_KEY'),
    onelookup: read('ONELOOKUP_API_KEY'),
    gravatar: read('GRAVATAR_API_KEY'),
    pdl: read('PDL_API_KEY'),
    hunter: read('HUNTER_API_KEY'),
    apollo: read('APOLLO_API_KEY'),
    exa: read('EXA_API_KEY'),
    ipinfo: read('IPINFO_TOKEN'),
  },

  /** AI images (optional): OpenAI's image API. */
  images: {
    apiKey: read('OPENAI_API_KEY'),
    model: read('IMAGE_MODEL', 'gpt-image-2'),
    quality: read('IMAGE_QUALITY', 'low'),
  },

  security: {
    /** Websites allowed to call this server from a browser, comma-separated. Empty: any. */
    allowedOrigins: read('ALLOWED_ORIGINS')
      .split(',')
      .map((origin) => origin.trim().replace(/\/$/, ''))
      .filter(Boolean),
    /** Requests per visitor IP per minute. One page view is about 6. 0: no limit. */
    requestsPerMinute: Number(read('RATE_LIMIT_PER_MINUTE', '60')),
  },

  /** Local development only: pretend the visitor has this public IP. */
  devVisitorIp: read('DEV_VISITOR_IP'),
};

/** Which AI is answering: the real one, or the built-in stand-in. */
export function aiMode(): 'live' | 'mock' | 'mock-error' {
  if (config.ai.mock === 'error') return 'mock-error';
  if (config.ai.mock === '1' || !config.ai.apiKey) return 'mock';
  return 'live';
}

function read(name: string, fallback = ''): string {
  return (process.env[name] ?? '').trim() || fallback;
}

function loadDotEnv() {
  try {
    process.loadEnvFile();
  } catch {
    // No .env file: the environment is used as it is.
  }
}
