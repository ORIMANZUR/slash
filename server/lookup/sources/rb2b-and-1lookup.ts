import { config } from '../../config.ts';
import { onelookupByEmail } from '../../identify/providers/onelookup.ts';
import { rb2bWorkProfile } from '../../identify/providers/rb2b.ts';
import { NEEDS_EMAIL, type Source } from '../source.ts';

/** The same two services as the IP lookup, asked by email instead (after a Google sign-in, for example). */

export const rb2bByEmail: Source = {
  name: 'rb2b',
  phase: 'fast',
  rank: 70,
  isAvailable: () => Boolean(config.keys.rb2b),
  needs: 'RB2B_API_KEY',
  async run(profile, signal) {
    if (!profile.email) return NEEDS_EMAIL;
    const work = await rb2bWorkProfile(profile.email, signal);
    if (!work) return { status: 'no_match' };
    return {
      status: 'matched',
      patch: { title: work.title, seniority: work.seniority, company: work.company, linkedinUrl: work.linkedinUrl, socials: work.linkedinUrl ? { linkedin: work.linkedinUrl } : {} },
    };
  },
};

export const onelookupByEmailSource: Source = {
  name: '1lookup',
  phase: 'fast',
  rank: 60,
  isAvailable: () => Boolean(config.keys.onelookup),
  needs: 'ONELOOKUP_API_KEY',
  async run(profile, signal) {
    if (!profile.email) return NEEDS_EMAIL;
    const found = await onelookupByEmail(profile.email, signal);
    return found ? { status: 'matched', patch: { location: found.location } } : { status: 'no_match' };
  },
};
