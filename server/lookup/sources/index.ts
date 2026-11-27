import type { Source } from '../source.ts';
import { apollo } from './apollo.ts';
import { companySite } from './company-site.ts';
import { gravatar } from './gravatar.ts';
import { hunter } from './hunter.ts';
import { ipLocation } from './ip-location.ts';
import { pdl } from './pdl.ts';
import { onelookupByEmailSource, rb2bByEmail } from './rb2b-and-1lookup.ts';
import { socialProfiles } from './social-profiles.ts';
import { webSearch } from './web-search.ts';

/**
 * Every lookup source. To add one: write a file that exports a Source (see ../source.ts) and add it
 * here. Sources without their key skip themselves, so this list can always hold all of them.
 */
export const ALL_SOURCES: Source[] = [
  // fast: while the visitor signs in
  ipLocation,
  gravatar,
  pdl,
  apollo,
  hunter,
  rb2bByEmail,
  onelookupByEmailSource,
  // deep: in the background
  companySite,
  webSearch,
  // last: builds on what the others found
  socialProfiles,
];
