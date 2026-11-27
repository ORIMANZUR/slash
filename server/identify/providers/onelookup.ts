import { config } from '../../config.ts';
import { postJson } from '../../http.ts';
import type { VisitorProfile } from '../../types.ts';
import type { ProviderResult } from './provider.ts';

/**
 * 1Lookup (https://1lookup.io): finds a person by IP or by email. Needs ONELOOKUP_API_KEY.
 * Billed only on a match.
 *   POST /reverse-ip-append    { ip }
 *   POST /reverse-email-append { email }
 */
const API = 'https://app.1lookup.io/api/v1';

export async function onelookupByIp(ip: string, signal: AbortSignal): Promise<ProviderResult> {
  if (!config.keys.onelookup) return { profile: null, status: 'skipped', note: 'no ONELOOKUP_API_KEY' };
  const response = await postJson(`${API}/reverse-ip-append`, { ip }, headers(), signal);
  if (response.status >= 400) return { profile: null, status: response.status === 404 ? 'no_match' : 'error', note: `HTTP ${response.status}` };
  const profile = toProfile(response.data);
  return profile ? { profile, status: 'matched' } : { profile: null, status: 'no_match' };
}

export async function onelookupByEmail(email: string, signal: AbortSignal): Promise<VisitorProfile | null> {
  if (!config.keys.onelookup) return null;
  const response = await postJson(`${API}/reverse-email-append`, { email }, headers(), signal);
  return response.status < 400 ? toProfile(response.data) : null;
}

function toProfile(body: any): VisitorProfile | null {
  const data = body?.data;
  const contact = data?.insights?.contact;
  if (!data?.classification?.matched || !contact?.first_name) return null;
  const place = data.insights.geolocation ?? {};
  return {
    fullName: [contact.first_name, contact.last_name].filter(Boolean).join(' '),
    firstName: contact.first_name,
    lastName: contact.last_name || undefined,
    email: contact.email || undefined,
    location: place.city || place.country_code ? { city: place.city, region: place.region, country: place.country_code } : undefined,
    foundBy: '1lookup',
  };
}

function headers() {
  return { Authorization: `Bearer ${config.keys.onelookup}` };
}
