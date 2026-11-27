import { lookup as resolveDns } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { Location } from '../types.ts';
import { isPrivateIp } from '../visitor-ip.ts';
import { cleanDomain } from './clean.ts';

/** Small helpers the lookup sources share. */

const PERSONAL_EMAIL_PROVIDERS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'hotmail.com', 'outlook.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'pm.me', 'gmx.com', 'gmx.net',
  'gmx.de', 'web.de', 'yandex.com', 'yandex.ru', 'mail.ru', 'zoho.com', 'tutanota.com', 'fastmail.com', 'hey.com',
  'walla.co.il', 'walla.com', 'bezeqint.net', 'netvision.net.il', '012.net.il', 'qq.com', '163.com', 'naver.com',
]);

/** The email's domain when it's a company's (dana@acme.com → acme.com), not a personal provider like Gmail. */
export function companyDomainOf(email?: string): string | undefined {
  const domain = email?.split('@')[1]?.toLowerCase();
  if (!domain || PERSONAL_EMAIL_PROVIDERS.has(domain) || /^(yahoo|hotmail|outlook|live)\./.test(domain)) return undefined;
  return cleanDomain(domain);
}

/** Usernames people often reuse on social networks, guessed from the email (dana.cohen88@ → dana.cohen88, danacohen88, dana.cohen). */
export function usernameGuesses(email?: string): string[] {
  const local = email?.split('@')[0]?.toLowerCase() ?? '';
  if (local.length < 5 || /^(info|contact|admin|hello|mail|office|support|sales|team)$/.test(local)) return [];
  const base = local.replace(/\+.*$/, '');
  return [...new Set([base, base.replace(/[^a-z0-9]/g, ''), base.replace(/\d+$/, '')])].filter((name) => name.length >= 5);
}

/** "Tel Aviv, Israel" → { city: "Tel Aviv", country: "Israel" }. */
export function parseLocation(text?: string): Location | undefined {
  const parts = (text ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return undefined;
  if (parts.length === 1) return { city: parts[0] };
  if (parts.length === 2) return { city: parts[0], country: parts[1] };
  return { city: parts[0], region: parts[1], country: parts[parts.length - 1] };
}

const PLATFORMS: Array<[RegExp, string]> = [
  [/linkedin\.com/i, 'linkedin'],
  [/instagram\.com/i, 'instagram'],
  [/tiktok\.com/i, 'tiktok'],
  [/youtube\.com|youtu\.be/i, 'youtube'],
  [/(^|\.)x\.com|twitter\.com/i, 'x'],
  [/facebook\.com|fb\.com/i, 'facebook'],
  [/threads\.(net|com)/i, 'threads'],
  [/github\.com/i, 'github'],
  [/bsky\.app/i, 'bluesky'],
  [/pinterest\./i, 'pinterest'],
  [/behance\.net/i, 'behance'],
  [/dribbble\.com/i, 'dribbble'],
];

/** The social network a URL belongs to ("https://www.instagram.com/dana" → "instagram"), if any. */
export function platformOf(url: string): string | undefined {
  try {
    const host = new URL(url).hostname;
    return PLATFORMS.find(([pattern]) => pattern.test(host))?.[1];
  } catch {
    return undefined;
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Buffer.from(digest).toString('hex');
}

/** "&amp;" → "&", "&#39;" → "'", and so on. */
export function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .trim();
}

/**
 * Before fetching a website we were told about, make sure it's on the public internet: no IP
 * literals, no local names, nothing that resolves to a private address. Otherwise a visitor could
 * make the server fetch pages from its own private network.
 */
export const network = {
  assertPublicHost: async (hostname: string): Promise<void> => {
    const host = hostname.toLowerCase();
    if (isIP(host) || host === 'localhost' || /\.(local|internal|lan|home|corp)$/.test(host) || !host.includes('.')) throw new Error(`blocked host ${host}`);
    const addresses = await resolveDns(host, { all: true });
    if (!addresses.length || addresses.some((a) => isPrivateIp(a.address) || a.address.startsWith('0.') || a.address === '::'))
      throw new Error(`blocked host ${host} (private address)`);
  },
};
