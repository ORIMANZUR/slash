import type { VisitorProfile } from '../types.ts';
import { splitName } from './names.ts';

/**
 * The welcome card is the last way to know a visitor: they type their name and, if they like,
 * pick a business type. This turns what they sent into a profile, or says what's wrong with it.
 */
export function profileFromWelcomeCard(body: any): { profile: VisitorProfile } | { error: string } {
  const fullName = typeof body?.fullName === 'string' ? body.fullName.trim().replace(/\s+/g, ' ') : '';
  const businessType = typeof body?.businessType === 'string' ? body.businessType.trim().slice(0, 80) : '';
  const about = typeof body?.about === 'string' ? body.about.trim().slice(0, 300) : '';
  if (fullName.length < 2 || fullName.length > 80) return { error: 'Please enter your name' };
  return {
    profile: {
      fullName,
      ...splitName(fullName),
      industry: businessType || undefined,
      about: about || undefined,
      foundBy: 'welcome-card',
    },
  };
}
