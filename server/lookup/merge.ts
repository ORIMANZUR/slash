import type { VisitorProfile } from '../types.ts';
import type { Patch } from './source.ts';

/**
 * Adds what a source found to the profile. A field is set when it's empty, or replaced when this
 * source is more trusted (higher rank) than the one that set it. `ranks` remembers, per field,
 * the rank of whoever set it last. Every field that changes records where it came from.
 */
export type Ranks = Record<string, number>;

/** What the visitor or Google said themselves outranks every source. */
export const SELF_REPORTED_RANK = 100;

const SINGLE_FIELDS = ['title', 'seniority', 'company', 'companyDomain', 'companyDescription', 'companySize', 'industry', 'about', 'headline', 'website', 'linkedinUrl'] as const;

export function startingRanks(profile: VisitorProfile): Ranks {
  const ranks: Ranks = {};
  for (const [field, value] of Object.entries(profile)) if (value !== undefined && value !== '') ranks[field] = SELF_REPORTED_RANK;
  return ranks;
}

export function mergeInto(profile: VisitorProfile, patch: Patch, source: { name: string; rank: number }, ranks: Ranks, url?: string) {
  const outranks = (field: string) => (ranks[field] ?? 0) < source.rank;
  const take = (field: string) => {
    ranks[field] = source.rank;
    profile.sources = [...(profile.sources ?? []).filter((s) => s.field !== field), { field, source: source.name, url }];
  };

  for (const field of SINGLE_FIELDS) {
    if (patch[field] && outranks(field)) {
      (profile as any)[field] = patch[field];
      take(field);
    }
  }

  if (patch.location && outranks('location')) {
    profile.location = patch.location;
    take('location');
  }

  for (const [platform, url] of Object.entries(patch.socials ?? {})) {
    if (!outranks(`socials.${platform}`)) continue;
    profile.socials = { ...profile.socials, [platform]: url };
    take(`socials.${platform}`);
  }
  if (profile.socials?.linkedin && !profile.linkedinUrl) profile.linkedinUrl = profile.socials.linkedin;

  for (const entry of patch.audience ?? []) {
    profile.audience = [...(profile.audience ?? []).filter((a) => a.platform !== entry.platform), entry];
    take(`audience.${entry.platform}`);
  }

  // Lists add up rather than replace.
  for (const field of ['interests', 'skills'] as const) {
    if (!patch[field]?.length) continue;
    profile[field] = [...new Set([...(profile[field] ?? []), ...patch[field]!])].slice(0, 12);
    take(field);
  }
}
