import { createHash } from 'node:crypto';
import { streamChat, type StreamEvent } from '../ai/client.ts';
import { failingMock, mockSection } from '../ai/mock.ts';
import { aiMode } from '../config.ts';
import { aiImagesOn } from '../images/ai-images.ts';
import type { PageSummary, SectionRequest, Site, VisitContext, VisitorProfile } from '../types.ts';
import { createHtmlCleaner } from './html-cleaner.ts';
import { buildMessages } from './prompt.ts';

/**
 * Writes one section for one visitor and streams its HTML.
 *
 *   writeSection()       yields clean HTML pieces as the AI writes them
 *   sectionHttpStream()  the same, as the body of an HTTP response
 *
 * If anything fails before the first piece is sent, the browser keeps the original section.
 */
export interface WriteInput {
  site: Site;
  page: PageSummary;
  section: SectionRequest;
  visitor: VisitorProfile;
  visit?: VisitContext;
  /** Write a new version even if a saved one exists. */
  fresh?: boolean;
}

export interface WriteStats {
  ai: string;
  fromCache: boolean;
  firstPieceMs: number | null;
  totalMs: number;
  characters: number;
  tokens?: number;
  /** The AI hit writing.maxTokens: the HTML is cut off. */
  cutOff?: boolean;
  /** How many times the AI was asked again because its reply wasn't HTML. */
  retries?: number;
  error?: string;
}

const saved = new Map<string, { html: string; savedAt: number }>();

export async function* writeSection(input: WriteInput, stats: WriteStats, signal?: AbortSignal): AsyncGenerator<string> {
  const startedAt = performance.now();
  stats.ai = aiMode();

  const cacheKey = input.site.writing.cacheSeconds > 0 ? keyFor(input) : '';
  const cached = cacheKey && !input.fresh ? savedVersion(cacheKey, input.site.writing.cacheSeconds) : null;
  if (cached) {
    stats.fromCache = true;
    stats.firstPieceMs = stats.totalMs = Math.round(performance.now() - startedAt);
    stats.characters = cached.length;
    yield cached;
    return;
  }

  let html = '';
  for await (const piece of writeWithOneRetry(input, stats, signal)) {
    if (stats.firstPieceMs === null) stats.firstPieceMs = Math.round(performance.now() - startedAt);
    html += piece;
    stats.characters = html.length;
    yield piece;
  }
  stats.totalMs = Math.round(performance.now() - startedAt);
  if (cacheKey && html.trim()) saved.set(cacheKey, { html, savedAt: Date.now() });
}

/**
 * Now and then a model answers with something that isn't a section (prose, a stray tool call).
 * Nothing is sent until the reply has started like HTML; if it doesn't, the AI is asked once more.
 */
async function* writeWithOneRetry(input: WriteInput, stats: WriteStats, signal?: AbortSignal): AsyncGenerator<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      yield* streamCleanHtml(input, stats, signal);
      return;
    } catch (error) {
      if (!(error instanceof NotHtmlError) || attempt >= 2 || signal?.aborted) throw error;
      stats.retries = attempt;
    }
  }
}

async function* streamCleanHtml(input: WriteInput, stats: WriteStats, signal?: AbortSignal): AsyncGenerator<string> {
  const cleaner = createHtmlCleaner();
  let beginning: string | null = ''; // held until we're sure the reply is HTML; null once it's checked

  for await (const event of aiReply(input, signal)) {
    if (event.usage?.completion_tokens) stats.tokens = event.usage.completion_tokens;
    if (event.finishReason === 'length') stats.cutOff = true;
    if (!event.text) continue;

    let piece = cleaner.push(event.text);
    if (beginning !== null) {
      beginning += piece;
      if (beginning.trimStart().length < CHARACTERS_TO_CHECK) continue;
      if (!startsLikeHtml(beginning)) throw new NotHtmlError(beginning);
      piece = beginning;
      beginning = null;
    }
    if (piece) yield piece;
  }

  let rest = cleaner.flush();
  if (beginning !== null) {
    rest = beginning + rest;
    if (!startsLikeHtml(rest)) throw new NotHtmlError(rest);
  }
  if (rest) yield rest;
}

/** The real AI, or the stand-in when there's no key. */
function aiReply(input: WriteInput, signal?: AbortSignal): AsyncGenerator<StreamEvent> {
  const mode = aiMode();
  if (mode === 'mock') return mockSection(input.section, input.visitor, signal);
  if (mode === 'mock-error') return failingMock();
  const messages = buildMessages({ ...input, aiImagesOn: aiImagesOn(input.site) });
  return streamChat(messages, { maxTokens: input.site.writing.maxTokens, temperature: input.site.writing.temperature, signal });
}

// ── Is it HTML? ──────────────────────────────────────────────────────────────

const CHARACTERS_TO_CHECK = 24;
const HTML_START = /^\s*<(style|section|div|article|header|main|aside|figure|h[1-6]|p|ul|ol|blockquote|table|picture|a|img|span)[\s>]/i;

/** Does the reply begin with an element a section can start with? */
export function startsLikeHtml(beginning: string): boolean {
  return HTML_START.test(beginning);
}

class NotHtmlError extends Error {
  constructor(beginning: string) {
    super(`the AI did not answer with HTML (it started with ${JSON.stringify(beginning.trim().slice(0, 40))})`);
  }
}

// ── As an HTTP response ──────────────────────────────────────────────────────

/** The section as a byte stream. An error before the first byte makes the browser keep the original section. */
export function sectionHttpStream(input: WriteInput, onFinished?: (stats: WriteStats) => void): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const stop = new AbortController();
  const stats: WriteStats = { ai: '', fromCache: false, firstPieceMs: null, totalMs: 0, characters: 0 };
  const startedAt = performance.now();
  let visitorLeft = false;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const piece of writeSection(input, stats, stop.signal)) {
          if (visitorLeft) break;
          controller.enqueue(encoder.encode(piece));
        }
        if (visitorLeft) {
          stats.error = 'the visitor left';
          return;
        }
        if (!stats.characters) throw new Error('the AI wrote no HTML');
        controller.close();
      } catch (error: any) {
        stats.error = visitorLeft ? 'the visitor left' : String(error?.message ?? error);
        stats.totalMs ||= Math.round(performance.now() - startedAt);
        if (!visitorLeft) controller.error(error);
      } finally {
        onFinished?.(stats);
      }
    },
    cancel() {
      visitorLeft = true;
      stop.abort();
    },
  });
}

// ── Saved versions (only when writing.cacheSeconds > 0) ──────────────────────

function savedVersion(key: string, cacheSeconds: number): string | null {
  const hit = saved.get(key);
  return hit && Date.now() - hit.savedAt < cacheSeconds * 1000 ? hit.html : null;
}

/** The same site, page, section and visitor (ignoring how they were found) get the same key. */
function keyFor(input: WriteInput): string {
  const { foundBy, confidence, picture, email, ...visitor } = input.visitor;
  return createHash('sha1')
    .update(JSON.stringify([input.site.id, input.section, input.page.truth, input.page.sections, visitor]))
    .digest('hex');
}
