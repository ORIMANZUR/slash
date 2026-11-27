import type { Context, Hono } from 'hono';
import { identifyByIp } from '../identify/by-ip.ts';
import { verifyGoogleToken } from '../identify/google.ts';
import { cleanVisitorId, visitors } from '../identify/visitors.ts';
import { profileFromWelcomeCard } from '../identify/welcome-card.ts';
import { log } from '../log.ts';
import { forgetLookup, getLookup, startLookup, waitForFastSources, type Lookup } from '../lookup/lookup.ts';
import type { LookupContext } from '../lookup/source.ts';
import { getSite } from '../sites.ts';
import type { Site, VisitorProfile } from '../types.ts';
import { visitorIp } from '../visitor-ip.ts';

/**
 * Finding out who the visitor is. slash.js tries these in order and stops at the first that works:
 *
 *   POST /api/identify          a returning visitor, or the IP lookup (no click)
 *   (Google One Tap runs in the browser)
 *   POST /api/identify/google   the token from Google One Tap (one tap, or none for returning visitors)
 *   POST /api/identify/name     the welcome card: a name and an optional business type
 *
 * Once a visitor is known, the profile search starts (see lookup/lookup.ts), and
 *   GET  /api/profile           returns the latest profile while it runs
 *   POST /api/forget            forgets the visitor
 */
export function identifyRoutes(app: Hono) {
  app.post('/api/identify', async (c) => {
    const { site, visitorId, body } = await readRequest(c);
    if (!site || !visitorId) return c.json({ error: 'site and visitorId are required' }, 400);

    const known = visitors.get(site.id, visitorId);
    if (known) return c.json({ profile: known, trace: [{ step: 'returning visitor', status: 'matched', ms: 0 }] });

    const ip = visitorIp(c);
    const { profile, trace } = await identifyByIp(site, ip);
    if (site.identify.byIp.length) log('identify', `${site.id} by IP → ${profile ? profile.foundBy : 'no match'}`, trace);
    if (!profile) return c.json({ profile: null, trace });

    visitors.save(site.id, visitorId, profile);
    const lookup = lookUp(site, visitorId, profile, lookupContext(c, body));
    return c.json({ profile, trace, lookup: summary(lookup) });
  });

  app.post('/api/identify/google', async (c) => {
    const { site, visitorId, body } = await readRequest(c);
    if (!site || !visitorId || typeof body.credential !== 'string') return c.json({ error: 'site, visitorId and credential are required' }, 400);

    const startedAt = Date.now();
    let profile: VisitorProfile;
    try {
      profile = await verifyGoogleToken(body.credential);
    } catch (error: any) {
      return c.json({ error: `Google sign-in was not accepted: ${error?.message ?? error}` }, 401);
    }
    visitors.save(site.id, visitorId, profile);
    log('identify', `${site.id} Google sign-in → ${profile.firstName}`);

    const lookup = lookUp(site, visitorId, profile, lookupContext(c, body));
    await waitForFastSources(site, lookup);
    const trace = [{ step: 'google sign-in', status: 'matched', ms: Date.now() - startedAt }];
    return c.json({ profile: lookup.profile, trace, lookup: summary(lookup) });
  });

  app.post('/api/identify/name', async (c) => {
    const { site, visitorId, body } = await readRequest(c);
    if (!site || !visitorId) return c.json({ error: 'site and visitorId are required' }, 400);
    const card = profileFromWelcomeCard(body);
    if ('error' in card) return c.json({ error: card.error }, 400);

    visitors.save(site.id, visitorId, card.profile);
    log('identify', `${site.id} welcome card → ${card.profile.firstName}${card.profile.industry ? ` (${card.profile.industry})` : ''}`);

    // No email here: the search runs on the name, the business type and the visit's rough location.
    const lookup = lookUp(site, visitorId, card.profile, lookupContext(c, body));
    await waitForFastSources(site, lookup);
    return c.json({ profile: lookup.profile, trace: [], lookup: summary(lookup) });
  });

  app.get('/api/profile', (c) => {
    const site = getSite(c.req.query('site'));
    const visitorId = cleanVisitorId(c.req.query('visitorId'));
    if (!site || !visitorId) return c.json({ error: 'site and visitorId are required' }, 400);
    const lookup = getLookup(site.id, visitorId);
    const profile = lookup?.profile ?? visitors.get(site.id, visitorId);
    if (!profile) return c.json({ error: 'unknown visitor' }, 404);
    return c.json({ profile, lookup: lookup ? summary(lookup) : { status: 'done', trace: [] } });
  });

  app.post('/api/forget', async (c) => {
    const { site, visitorId } = await readRequest(c);
    if (site && visitorId) {
      visitors.forget(site.id, visitorId);
      forgetLookup(site.id, visitorId);
    }
    return c.json({ ok: true });
  });
}

async function readRequest(c: Context): Promise<{ site: Site | null; visitorId: string; body: any }> {
  const body = await c.req.json().catch(() => ({}));
  return { site: getSite(body.site), visitorId: cleanVisitorId(body.visitorId), body };
}

/** Start the profile search, and log what it found when it's done. */
function lookUp(site: Site, visitorId: string, profile: VisitorProfile, context: LookupContext): Lookup {
  return startLookup(site, visitorId, profile, context, (lookup) => {
    const fields = [...new Set((lookup.profile.sources ?? []).map((s) => s.field.split('.')[0]))];
    const seconds = ((lookup.finishedAt! - lookup.startedAt) / 1000).toFixed(1);
    log('lookup', `${site.id} → ${lookup.profile.firstName}: ${fields.length ? fields.join(', ') : 'nothing new'} (${seconds}s)`);
  });
}

function lookupContext(c: Context, body: any): LookupContext {
  const visit = body?.context ?? {};
  return {
    ip: visitorIp(c),
    timezone: typeof visit.timezone === 'string' ? visit.timezone.slice(0, 60) : undefined,
    language: typeof visit.language === 'string' ? visit.language.slice(0, 20) : undefined,
  };
}

function summary(lookup: Lookup) {
  return { status: lookup.status, trace: lookup.trace };
}
