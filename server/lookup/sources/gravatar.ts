import { config } from '../../config.ts';
import { getJson } from '../../http.ts';
import { parseLocation, platformOf, sha256Hex } from '../helpers.ts';
import { fromHttpStatus, NEEDS_EMAIL, type Source } from '../source.ts';

/** Gravatar: the public profile people write about themselves, found by email. Free; GRAVATAR_API_KEY only raises the limit. */
export const gravatar: Source = {
  name: 'gravatar',
  phase: 'fast',
  rank: 90,
  isAvailable: () => true,
  async run(profile, signal) {
    if (!profile.email) return NEEDS_EMAIL;
    const hash = await sha256Hex(profile.email.trim().toLowerCase());
    const headers: Record<string, string> = config.keys.gravatar ? { Authorization: `Bearer ${config.keys.gravatar}` } : {};
    const response = await getJson(`https://api.gravatar.com/v3/profiles/${hash}`, headers, signal);
    if (response.status !== 200 || !response.data) return fromHttpStatus(response.status);

    const found = response.data;
    return {
      status: 'matched',
      patch: {
        title: found.job_title,
        company: found.company,
        about: found.description,
        location: parseLocation(found.location),
        socials: verifiedAccounts(found.verified_accounts),
        website: (found.links ?? []).map((link: any) => link?.url).find((url: string) => url && !platformOf(url)),
        interests: (found.interests ?? []).map((interest: any) => interest?.name).filter(Boolean),
      },
      urls: [found.profile_url].filter(Boolean),
    };
  },
};

function verifiedAccounts(accounts: any[] = []): Record<string, string> {
  const socials: Record<string, string> = {};
  for (const account of accounts) {
    if (account?.is_hidden || !account?.url) continue;
    socials[platformOf(account.url) ?? String(account.service_type ?? 'other').toLowerCase()] = account.url;
  }
  return socials;
}
