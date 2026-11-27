import type { VisitorProfile } from '../types.ts';

/**
 * Who each visitor is, kept in memory by site and visitor id (a random id the browser keeps).
 * Profiles are forgotten after 30 days, or on restart. For several servers, replace this with a
 * shared store (Redis, a database): nothing else needs to change.
 */
const KEEP_FOR_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_VISITORS = 50_000;
const profiles = new Map<string, { profile: VisitorProfile; savedAt: number }>();

export const visitors = {
  get(siteId: string, visitorId: string): VisitorProfile | null {
    const saved = profiles.get(key(siteId, visitorId));
    if (!saved || Date.now() - saved.savedAt > KEEP_FOR_MS) return null;
    return saved.profile;
  },

  save(siteId: string, visitorId: string, profile: VisitorProfile) {
    if (profiles.size >= MAX_VISITORS) profiles.delete(profiles.keys().next().value!); // drop the oldest
    profiles.set(key(siteId, visitorId), { profile, savedAt: Date.now() });
  },

  forget(siteId: string, visitorId: string) {
    profiles.delete(key(siteId, visitorId));
  },
};

/** A visitor id is a random string the browser made: letters, digits, - and _. Anything else is refused. */
export function cleanVisitorId(value: unknown): string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(value) ? value : '';
}

function key(siteId: string, visitorId: string): string {
  return `${siteId}:${visitorId}`;
}
