import type { VisitorProfile } from '../types.ts';

/**
 * Every lookup source follows this contract. A source gets the profile so far and returns what it
 * found as a "patch" (a few fields). It never edits the profile itself: merge.ts does that.
 */
export interface Source {
  name: string;
  /**
   * When it runs:
   *   'fast' while the visitor signs in (the answer waits for these, up to lookup.waitMs)
   *   'deep' in the background afterwards
   *   'last' after the deep sources (it builds on what they found)
   */
  phase: 'fast' | 'deep' | 'last';
  /** How much to trust it. When two sources disagree on a field, the higher rank wins. */
  rank: number;
  /** False when it's missing its key. */
  isAvailable: () => boolean;
  /** What it's missing when it isn't available, shown in the trace (e.g. "PDL_API_KEY"). */
  needs?: string;
  run: (profile: VisitorProfile, signal: AbortSignal, context: LookupContext) => Promise<SourceResult>;
}

/** What a source found. `urls` are the public pages the facts came from. */
export interface SourceResult {
  status: 'matched' | 'no_match' | 'skipped' | 'error';
  patch?: Patch;
  note?: string;
  urls?: string[];
}

/** What we know about the visit itself, without knowing who it is. */
export interface LookupContext {
  ip?: string;
  timezone?: string;
  language?: string;
}

/** The profile fields a source may fill in. Only work-related and public ones. */
export type Patch = Partial<
  Pick<
    VisitorProfile,
    | 'title'
    | 'seniority'
    | 'company'
    | 'companyDomain'
    | 'companyDescription'
    | 'companySize'
    | 'industry'
    | 'about'
    | 'headline'
    | 'website'
    | 'linkedinUrl'
    | 'location'
    | 'socials'
    | 'audience'
    | 'interests'
    | 'skills'
  >
>;

/** An HTTP error status as a source result: 404 is "no match"; the others say what's likely wrong. */
export function fromHttpStatus(status: number): SourceResult {
  if (status === 404) return { status: 'no_match' };
  if (status === 401 || status === 403) return { status: 'error', note: `HTTP ${status} (check the API key)` };
  if (status === 402) return { status: 'error', note: 'HTTP 402 (out of credits)' };
  return { status: 'error', note: `HTTP ${status}` };
}

/** Sources that need an email to work say so instead of guessing. */
export const NEEDS_EMAIL: SourceResult = { status: 'skipped', note: 'no email' };
