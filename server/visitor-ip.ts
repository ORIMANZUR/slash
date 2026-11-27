import type { Context } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { config } from './config.ts';

/** The visitor's IP: DEV_VISITOR_IP (local testing), else the first X-Forwarded-For hop, else the connection's address. */
export function visitorIp(c: Context): string {
  if (config.devVisitorIp) return config.devVisitorIp;
  const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return withoutIpv4Prefix(forwarded);
  try {
    return withoutIpv4Prefix(getConnInfo(c).remote.address ?? '');
  } catch {
    return '';
  }
}

/** Local, private and link-local addresses can't be traced to a person or a place. */
export function isPrivateIp(ip: string): boolean {
  if (!ip) return true;
  if (ip === '::1' || ip.startsWith('127.') || ip.startsWith('10.') || ip.startsWith('192.168.')) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true;
  return ip.startsWith('169.254.') || /^f[cd]/i.test(ip) || /^fe80/i.test(ip);
}

/** "::ffff:1.2.3.4" (an IPv4 address written as IPv6) → "1.2.3.4". */
function withoutIpv4Prefix(ip: string): string {
  return ip.replace(/^::ffff:/, '');
}
