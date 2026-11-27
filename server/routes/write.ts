import type { Hono } from 'hono';
import { cleanVisitorId, visitors } from '../identify/visitors.ts';
import { log } from '../log.ts';
import { getLookup } from '../lookup/lookup.ts';
import { getSite } from '../sites.ts';
import type { SectionRequest, VisitorProfile } from '../types.ts';
import { sectionHttpStream, type WriteStats } from '../write/write.ts';

/**
 * POST /api/write: write one section for one visitor, streamed as HTML.
 * slash.js calls it once per section, all at the same time.
 */
export function writeRoutes(app: Hono) {
  app.post('/api/write', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const site = getSite(body.site);
    if (!site) return c.json({ error: 'unknown site' }, 404);

    const section = body.section as SectionRequest;
    if (!section || typeof section.id !== 'string' || typeof section.goal !== 'string' || !section.goal.trim())
      return c.json({ error: 'section.id and section.goal are required' }, 400);

    const visitor = knownVisitor(site.id, cleanVisitorId(body.visitorId), body.visitor);
    if (!visitor) return c.json({ error: 'unknown visitor' }, 400);

    const stream = sectionHttpStream({ site, page: body.page ?? {}, section, visitor, visit: body.visit, fresh: Boolean(body.fresh) }, (stats) =>
      log('write', `${site.id}/${section.id} for ${visitor.firstName} (${visitor.foundBy}) ${describe(stats)}`),
    );
    return new Response(stream, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' },
    });
  });
}

/**
 * Who the section is for: the server's own record of the visitor (with everything the lookup
 * found so far). If the server has restarted and forgotten them, the copy the browser kept is used.
 */
function knownVisitor(siteId: string, visitorId: string, browserCopy: any): VisitorProfile | null {
  if (visitorId) {
    const known = getLookup(siteId, visitorId)?.profile ?? visitors.get(siteId, visitorId);
    if (known) return known;
  }
  if (browserCopy && typeof browserCopy.fullName === 'string' && typeof browserCopy.firstName === 'string') return browserCopy as VisitorProfile;
  return null;
}

function describe(stats: WriteStats): string {
  const parts = [`ai=${stats.ai}`, stats.fromCache ? 'saved copy' : '', `first=${stats.firstPieceMs ?? '-'}ms`, `total=${stats.totalMs}ms`, `chars=${stats.characters}`];
  if (stats.tokens) parts.push(`tokens=${stats.tokens}`);
  if (stats.cutOff) parts.push('CUT OFF (raise writing.maxTokens)');
  if (stats.error) parts.push(`ERROR ${stats.error}`);
  return parts.filter(Boolean).join(' ');
}
