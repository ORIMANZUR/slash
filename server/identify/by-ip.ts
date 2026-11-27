import type { Site, TraceStep, VisitorProfile } from '../types.ts';
import { isPrivateIp } from '../visitor-ip.ts';
import { onelookupByIp } from './providers/onelookup.ts';
import type { IpProvider } from './providers/provider.ts';
import { rb2bByIp } from './providers/rb2b.ts';

/**
 * Identify a visitor by IP, with no click: try the site's providers (identify.byIp) in order,
 * all within one time budget, and stop at the first match.
 *
 * This is off unless the site lists providers AND has their keys, because it identifies people
 * without asking them. Check the privacy laws where your visitors are before turning it on.
 */
const PROVIDERS: Record<string, IpProvider> = {
  rb2b: rb2bByIp,
  '1lookup': onelookupByIp,
};

export async function identifyByIp(site: Site, ip: string): Promise<{ profile: VisitorProfile | null; trace: TraceStep[] }> {
  const trace: TraceStep[] = [];
  const providers = site.identify.byIp;

  if (isPrivateIp(ip)) {
    for (const name of providers) trace.push({ step: name, status: 'skipped', ms: 0, note: `local or private IP ${ip || '(none)'}` });
    return { profile: null, trace };
  }

  const deadline = Date.now() + site.identify.byIpBudgetMs;
  for (const name of providers) {
    const timeLeft = deadline - Date.now();
    if (timeLeft <= 50) {
      trace.push({ step: name, status: 'timeout', ms: 0, note: 'no time left in the budget' });
      continue;
    }
    const step = await tryProvider(name, PROVIDERS[name], ip, timeLeft);
    trace.push(step.trace);
    if (step.profile) return { profile: step.profile, trace };
  }
  return { profile: null, trace };
}

async function tryProvider(name: string, provider: IpProvider, ip: string, timeLimitMs: number) {
  const startedAt = Date.now();
  try {
    const result = await provider(ip, AbortSignal.timeout(timeLimitMs));
    return { profile: result.profile, trace: { step: name, status: result.status, ms: Date.now() - startedAt, note: result.note } as TraceStep };
  } catch (error: any) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return { profile: null, trace: { step: name, status: timedOut ? 'timeout' : 'error', ms: Date.now() - startedAt, note: String(error?.message ?? error) } as TraceStep };
  }
}
