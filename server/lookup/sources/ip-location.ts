import { config } from '../../config.ts';
import { getJson } from '../../http.ts';
import { isPrivateIp } from '../../visitor-ip.ts';
import { fromHttpStatus, type Source } from '../source.ts';

/** The visitor's rough area from their IP (ipinfo.io). A second detail to match public profiles on. Free; IPINFO_TOKEN raises the limit. */
const countryName = new Intl.DisplayNames(['en'], { type: 'region' });

export const ipLocation: Source = {
  name: 'ip location',
  phase: 'fast',
  rank: 30,
  isAvailable: () => true,
  async run(_profile, signal, context) {
    if (!context.ip || isPrivateIp(context.ip)) return { status: 'skipped', note: 'no public IP' };
    const token = config.keys.ipinfo ? `?token=${encodeURIComponent(config.keys.ipinfo)}` : '';
    const response = await getJson(`https://ipinfo.io/${encodeURIComponent(context.ip)}/json${token}`, {}, signal);
    const place = response.data;
    if (response.status !== 200 || !place || place.bogon) return fromHttpStatus(response.status === 200 ? 404 : response.status);
    const country = place.country ? nameOfCountry(place.country) : undefined;
    if (!place.city && !country) return { status: 'no_match' };
    return { status: 'matched', note: 'approximate', patch: { location: { city: place.city, region: place.region, country } } };
  },
};

function nameOfCountry(code: string): string {
  try {
    return countryName.of(code) ?? code;
  } catch {
    return code;
  }
}
