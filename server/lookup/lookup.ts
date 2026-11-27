import { visitors } from '../identify/visitors.ts';
import type { Site, TraceStep, VisitorProfile } from '../types.ts';
import { cleanPatch } from './clean.ts';
import { mergeInto, startingRanks, type Ranks } from './merge.ts';
import type { LookupContext, Source } from './source.ts';
import { ALL_SOURCES } from './sources/index.ts';

/**
 * The profile search: once Slash knows a name or an email, it asks the lookup sources for more
 * (work, company, public profiles), in three phases:
 *
 *   fast  all at once, while the visitor signs in (sign-in waits up to lookup.waitMs for them)
 *   deep  in the background: the company's website, a web search checked by the AI
 *   last  in the background: details about the social profiles found
 *
 * Every result is merged as it arrives and the saved profile is updated, so the browser can ask
 * GET /api/profile for the latest version.
 */
export interface Lookup {
  status: 'running' | 'done';
  profile: VisitorProfile;
  trace: TraceStep[];
  startedAt: number;
  finishedAt?: number;
  /** Settles when the fast sources are done. */
  fastDone: Promise<void>;
  /** Settles when every source is done. */
  allDone: Promise<void>;
}

const TIME_LIMIT_MS: Record<Source['phase'], number> = { fast: 6000, deep: 25000, last: 50000 };
const lookups = new Map<string, Lookup>();

export function startLookup(site: Site, visitorId: string, profile: VisitorProfile, context: LookupContext, onDone?: (lookup: Lookup) => void): Lookup {
  const key = `${site.id}:${visitorId}`;
  const running = lookups.get(key);
  if (running?.status === 'running') return running;
  forgetFinishedLookupsIfMany();

  const lookup: Lookup = {
    status: 'running',
    profile: { ...profile, sources: [...(profile.sources ?? [])] },
    trace: [],
    startedAt: Date.now(),
    fastDone: Promise.resolve(),
    allDone: Promise.resolve(),
  };
  lookups.set(key, lookup);

  const sources = sourcesFor(site);
  const ranks = startingRanks(profile);
  const save = () => visitors.save(site.id, visitorId, lookup.profile);
  const runPhase = (phase: Source['phase']) =>
    Promise.allSettled(sources.filter((s) => s.phase === phase).map((s) => runSource(lookup, s, ranks, context, save))).then(() => {});

  lookup.fastDone = runPhase('fast');
  lookup.allDone = lookup.fastDone
    .then(() => runPhase('deep'))
    .then(() => runPhase('last'))
    .finally(() => {
      lookup.status = 'done';
      lookup.finishedAt = Date.now();
      save();
      onDone?.(lookup);
    });
  return lookup;
}

export function getLookup(siteId: string, visitorId: string): Lookup | undefined {
  return lookups.get(`${siteId}:${visitorId}`);
}

export function forgetLookup(siteId: string, visitorId: string) {
  lookups.delete(`${siteId}:${visitorId}`);
}

/** Wait for the fast sources, but no longer than the site's lookup.waitMs. */
export async function waitForFastSources(site: Site, lookup: Lookup): Promise<void> {
  await Promise.race([lookup.fastDone, new Promise((resolve) => setTimeout(resolve, site.identify.lookup.waitMs))]);
}

/** The sources this site uses: only the ones it lists (if it lists any), and the deep ones only if it wants them. */
function sourcesFor(site: Site): Source[] {
  const { only, deep } = site.identify.lookup;
  return ALL_SOURCES.filter((s) => (only.length === 0 || only.includes(s.name)) && (s.phase === 'fast' || deep));
}

async function runSource(lookup: Lookup, source: Source, ranks: Ranks, context: LookupContext, save: () => void) {
  if (!source.isAvailable()) {
    lookup.trace.push({ step: source.name, status: 'skipped', ms: 0, note: source.needs ? `no ${source.needs}` : 'off' });
    return;
  }
  const startedAt = Date.now();
  const timeLimit = TIME_LIMIT_MS[source.phase];
  try {
    const result = await source.run(lookup.profile, AbortSignal.timeout(timeLimit), context);
    lookup.trace.push({ step: source.name, status: result.status, ms: Date.now() - startedAt, note: result.note });
    if (result.patch) {
      mergeInto(lookup.profile, cleanPatch(result.patch), source, ranks, result.urls?.[0]);
      save();
    }
  } catch (error: any) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    const note = timedOut ? `over ${timeLimit / 1000}s` : String(error?.message ?? error).slice(0, 160);
    lookup.trace.push({ step: source.name, status: timedOut ? 'timeout' : 'error', ms: Date.now() - startedAt, note });
  }
}

function forgetFinishedLookupsIfMany() {
  if (lookups.size <= 5000) return;
  for (const [key, lookup] of lookups) if (lookup.status === 'done') lookups.delete(key);
}
