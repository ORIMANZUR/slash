import { config } from '../../config.ts';
import { postJson } from '../../http.ts';
import type { Audience } from '../../types.ts';
import type { Source } from '../source.ts';

/** Followers, the verified mark and the bio of the social profiles found so far (1Lookup). Needs ONELOOKUP_API_KEY. */
const CHECKABLE = ['instagram', 'tiktok', 'youtube', 'x', 'facebook', 'threads', 'bluesky'];

export const socialProfiles: Source = {
  name: 'social profiles',
  phase: 'last',
  rank: 85,
  isAvailable: () => Boolean(config.keys.onelookup),
  needs: 'ONELOOKUP_API_KEY',
  async run(profile, signal) {
    const targets = Object.entries(profile.socials ?? {})
      .filter(([platform]) => CHECKABLE.includes(platform))
      .slice(0, 3);
    if (!targets.length) return { status: 'skipped', note: 'no Instagram, TikTok, YouTube, X or Facebook profile found' };

    const checks = await Promise.allSettled(
      targets.map(([, url]) => postJson('https://app.1lookup.io/api/v1/social-profile-check', { url }, { Authorization: `Bearer ${config.keys.onelookup}` }, signal)),
    );
    const audience: Audience[] = [];
    checks.forEach((check, i) => {
      if (check.status !== 'fulfilled' || check.value.status !== 200) return;
      const account = check.value.data?.data?.classification;
      const details = check.value.data?.data?.insights?.social_profile_check_result ?? {};
      if (!account?.exists || account.private) return;
      audience.push({ platform: targets[i][0], handle: account.handle, followers: account.followers, verified: account.verified, bio: details.bio });
    });
    return audience.length ? { status: 'matched', patch: { audience }, urls: targets.map(([, url]) => url) } : { status: 'no_match' };
  },
};
