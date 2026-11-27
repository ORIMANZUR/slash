import { createRemoteJWKSet, jwtVerify } from 'jose';
import { config } from '../config.ts';
import type { VisitorProfile } from '../types.ts';

/**
 * Google One Tap: when a visitor taps "Continue as …", Google gives the browser a signed token.
 * The browser sends it here; we check Google's signature and that it was made for our client id,
 * then read the name, email and photo from it.
 */
const GOOGLE_KEYS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

export async function verifyGoogleToken(token: string): Promise<VisitorProfile> {
  if (!config.googleClientId) throw new Error('GOOGLE_CLIENT_ID is not set');
  const { payload } = await jwtVerify(token, GOOGLE_KEYS, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience: config.googleClientId,
  });
  const claims = payload as Record<string, any>;
  const fullName: string = claims.name || [claims.given_name, claims.family_name].filter(Boolean).join(' ');
  if (!fullName) throw new Error('the Google token has no name');
  return {
    fullName,
    firstName: claims.given_name || fullName.split(' ')[0],
    lastName: claims.family_name || undefined,
    email: claims.email_verified ? claims.email : undefined,
    picture: claims.picture || undefined,
    foundBy: 'google',
  };
}
