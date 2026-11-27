import type { SectionRequest, VisitorProfile } from '../types.ts';
import type { StreamEvent } from './client.ts';

/**
 * A stand-in for the AI, used when there's no AI_API_KEY (or AI_MOCK=1). It streams a simple
 * section that names the visitor and the goal, so you can try Slash, and run the tests, offline.
 */
export async function* mockSection(section: SectionRequest, visitor: VisitorProfile, signal?: AbortSignal): AsyncGenerator<StreamEvent> {
  const html = mockHtml(section, visitor);
  for (let i = 0; i < html.length; i += 48) {
    if (signal?.aborted) return;
    await new Promise((resolve) => setTimeout(resolve, 12));
    yield { text: html.slice(i, i + 48) };
  }
  yield { usage: { completion_tokens: Math.round(html.length / 4) } };
}

/** The stand-in that always fails (AI_MOCK=error): for testing that pages keep their original sections. */
export async function* failingMock(): AsyncGenerator<StreamEvent> {
  throw new Error('mock AI failure (AI_MOCK=error)');
}

function mockHtml(section: SectionRequest, visitor: VisitorProfile): string {
  const work = visitor.title ? `${visitor.title}${visitor.company ? ` at ${visitor.company}` : ''}` : (visitor.about ?? visitor.industry ?? 'you');
  return (
    `<section class="slash" data-mock="true"><div class="slash-wrap slash-stack" style="--gap:12px">` +
    `<p class="slash-eyebrow">Mock AI</p>` +
    `<h2 class="slash-h2">${escapeHtml(visitor.firstName)}, the “${escapeHtml(section.id)}” section is yours</h2>` +
    `<p class="slash-body slash-muted">Goal: ${escapeHtml(section.goal)}</p>` +
    `<p class="slash-body slash-muted">Written for: ${escapeHtml(work)}</p>` +
    `<p class="slash-small slash-muted">Set AI_API_KEY to have a real model write it.</p>` +
    `</div></section>`
  );
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
}
