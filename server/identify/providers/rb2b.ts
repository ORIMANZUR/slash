import { config } from '../../config.ts';
import { postJson } from '../../http.ts';
import type { VisitorProfile } from '../../types.ts';
import { splitName } from '../names.ts';
import type { ProviderResult } from './provider.ts';

/**
 * RB2B (https://www.rb2b.com/apis): finds US business visitors by IP. Needs RB2B_API_KEY.
 *   1. POST /ip_to_hem               the IP → hashed emails seen on it, with a score
 *   2. POST /hem_to_business_profile the best hashed email → name, title, company, LinkedIn
 */
const API = 'https://api.rb2b.com/api/v1';

export async function rb2bByIp(ip: string, signal: AbortSignal): Promise<ProviderResult> {
  if (!config.keys.rb2b) return { profile: null, status: 'skipped', note: 'no RB2B_API_KEY' };

  const hashedEmails = await postJson(`${API}/ip_to_hem`, { ip_address: ip }, headers(), signal);
  if (hashedEmails.status === 404) return { profile: null, status: 'no_match' };
  if (hashedEmails.status >= 400) return { profile: null, status: 'error', note: `ip_to_hem HTTP ${hashedEmails.status}` };

  const best = bestMatch(hashedEmails.data?.results ?? []);
  if (!best) return { profile: null, status: 'no_match', note: 'no hashed email for this IP' };

  const work = await rb2bWorkProfile(best.md5, signal);
  if (!work) return { profile: null, status: 'no_match', note: 'no business profile for that email' };
  return { profile: { ...work, foundBy: 'rb2b', confidence: best.score }, status: 'matched' };
}

/** An email (plain or hashed) → the person's work profile. Also used by the profile search. */
export async function rb2bWorkProfile(emailOrHash: string, signal: AbortSignal): Promise<Omit<VisitorProfile, 'foundBy'> | null> {
  if (!config.keys.rb2b) return null;
  const response = await postJson(`${API}/hem_to_business_profile`, { email: emailOrHash }, headers(), signal);
  const person = response.status < 400 ? response.data?.result : null;
  if (!person?.name) return null;
  return {
    fullName: person.name,
    ...splitName(person.name),
    title: person.title || undefined,
    seniority: person.seniority || undefined,
    company: person.company || undefined,
    linkedinUrl: person.linkedin_slug ? `https://www.linkedin.com/in/${person.linkedin_slug}` : undefined,
  };
}

function bestMatch(results: Array<{ md5?: string; score?: number }>): { md5: string; score?: number } | null {
  const best = [...results].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
  return best?.md5 ? { md5: best.md5, score: best.score } : null;
}

function headers() {
  return { 'Api-Key': config.keys.rb2b };
}
