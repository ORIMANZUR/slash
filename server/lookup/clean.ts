import type { Patch } from './source.ts';

/**
 * Everything a source finds passes through cleanPatch before it's kept.
 *
 * Kept: work and business information, and public profiles.
 * Never kept: phone numbers, email addresses (beyond the one the visitor signed in with),
 * street addresses, birth dates, family, health, religion, politics or finances.
 * Free text is scrubbed of emails and phone numbers too, and cut to a sensible length.
 */
const TEXT_FIELDS = ['title', 'seniority', 'company', 'industry', 'about', 'headline', 'companyDescription', 'companySize'] as const;
const MAX_LENGTH: Record<string, number> = { about: 400, headline: 160, companyDescription: 300 };

export function cleanPatch(patch: Patch): Patch {
  const clean: Patch = {};

  for (const field of TEXT_FIELDS) {
    const text = cleanText(patch[field], MAX_LENGTH[field] ?? 120);
    if (text) clean[field] = text;
  }
  const website = cleanUrl(patch.website);
  if (website) clean.website = website;
  const linkedinUrl = cleanUrl(patch.linkedinUrl);
  if (linkedinUrl) clean.linkedinUrl = linkedinUrl;
  const companyDomain = cleanDomain(patch.companyDomain);
  if (companyDomain) clean.companyDomain = companyDomain;

  const location = cleanLocation(patch.location);
  if (location) clean.location = location;
  const socials = cleanSocials(patch.socials);
  if (socials) clean.socials = socials;
  if (patch.audience?.length) clean.audience = cleanAudience(patch.audience);

  for (const field of ['interests', 'skills'] as const) {
    const list = cleanList(patch[field]);
    if (list.length) clean[field] = list;
  }
  return clean;
}

/** Free text without emails or phone numbers, ending at a full sentence (or word) within `max` characters. */
export function cleanText(value: unknown, max = 200): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, ' ')
    .replace(/\+?\d[\d\s().-]{7,}\d/g, (run) => ((run.match(/\d/g) ?? []).length >= 9 ? ' ' : run)) // phone-like: 9+ digits
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return undefined;
  return text.length <= max ? text : shorten(text, max);
}

function shorten(text: string, max: number): string {
  const cut = text.slice(0, max);
  const lastSentenceEnd = cut.lastIndexOf('. ');
  if (lastSentenceEnd > max * 0.5) return cut.slice(0, lastSentenceEnd + 1);
  const lastSpace = cut.lastIndexOf(' ');
  return cut.slice(0, lastSpace > 0 ? lastSpace : max).replace(/[,;:\s]+$/, '') + '…';
}

/** An http(s) URL without its #fragment or trailing slash, or undefined. "example.com" becomes "https://example.com". */
export function cleanUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const withScheme = /^https?:\/\//i.test(value.trim()) ? value.trim() : `https://${value.trim()}`;
  try {
    const url = new URL(withScheme);
    if (!url.hostname.includes('.')) return undefined;
    url.hash = '';
    return url.toString().replace(/\/$/, '');
  } catch {
    return undefined;
  }
}

/** "https://www.Example.com/about" → "example.com". */
export function cleanDomain(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const domain = value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0];
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) ? domain : undefined;
}

function cleanLocation(location: Patch['location']): Patch['location'] {
  if (!location) return undefined;
  const clean = { city: cleanText(location.city, 60), region: cleanText(location.region, 60), country: cleanText(location.country, 60) };
  return clean.city || clean.region || clean.country ? clean : undefined;
}

function cleanSocials(socials: Patch['socials']): Patch['socials'] {
  const clean: Record<string, string> = {};
  for (const [platform, url] of Object.entries(socials ?? {})) {
    const link = cleanUrl(url);
    if (link && /^[a-z0-9_-]{2,20}$/i.test(platform)) clean[platform.toLowerCase()] = link;
  }
  return Object.keys(clean).length ? clean : undefined;
}

function cleanAudience(audience: NonNullable<Patch['audience']>): NonNullable<Patch['audience']> {
  return audience.slice(0, 6).map((entry) => ({
    platform: String(entry.platform).toLowerCase().slice(0, 20),
    handle: entry.handle ? String(entry.handle).slice(0, 60) : undefined,
    followers: typeof entry.followers === 'number' && entry.followers >= 0 ? entry.followers : undefined,
    verified: typeof entry.verified === 'boolean' ? entry.verified : undefined,
    bio: cleanText(entry.bio, 200),
  }));
}

function cleanList(list: unknown[] | undefined): string[] {
  const items = (list ?? []).map((item) => cleanText(String(item), 40)).filter((item): item is string => Boolean(item));
  return [...new Set(items)].slice(0, 12);
}
