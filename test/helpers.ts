import { config } from '../server/config.ts';
import { getSite } from '../server/sites.ts';
import type { Site, VisitorProfile } from '../server/types.ts';

/** Shared fixtures and fakes for the tests. */

export function exampleSite(changes: Partial<Site> = {}): Site {
  return { ...getSite('example')!, ...changes };
}

export const DANA: VisitorProfile = {
  fullName: 'Dana Cohen',
  firstName: 'Dana',
  lastName: 'Cohen',
  title: 'Owner',
  company: 'Northside Fitness',
  industry: 'Fitness & wellness',
  foundBy: 'welcome-card',
};

const realFetch = globalThis.fetch;

/** Replace fetch: each request goes to the handler for the last part of its URL path. Unknown paths get a 404. */
export function fakeFetch(routes: Record<string, (body: any, url: string) => [number, unknown] | Promise<[number, unknown]>>): string[] {
  const calls: string[] = [];
  globalThis.fetch = (async (url: string | URL, init: any = {}) => {
    const path = new URL(String(url)).pathname.split('/').pop()!;
    calls.push(path);
    const handler = routes[path];
    if (!handler) return new Response('not found', { status: 404 });
    const [status, json] = await handler(init.body ? JSON.parse(init.body) : undefined, String(url));
    return new Response(JSON.stringify(json), { status });
  }) as typeof fetch;
  return calls;
}

/** Replace fetch with a fake AI that streams the next reply on each call, a few characters at a time. */
export function fakeAi(...replies: string[]): () => number {
  let calls = 0;
  config.ai.apiKey = 'test-key';
  config.ai.mock = '';
  globalThis.fetch = (async () => {
    const text = replies[Math.min(calls++, replies.length - 1)];
    const events: string[] = [];
    for (let i = 0; i < text.length; i += 7) events.push(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(i, i + 7) } }] })}\n\n`);
    events.push('data: [DONE]\n\n');
    return new Response(events.join(''), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  }) as typeof fetch;
  return () => calls;
}

const savedConfig = structuredClone({ ai: config.ai, keys: config.keys, security: config.security, googleClientId: config.googleClientId });

/** Put fetch and every setting a test may have changed back. Call it in afterEach. */
export function restore() {
  globalThis.fetch = realFetch;
  Object.assign(config.ai, structuredClone(savedConfig.ai));
  Object.assign(config.keys, structuredClone(savedConfig.keys));
  Object.assign(config.security, structuredClone(savedConfig.security));
  config.googleClientId = savedConfig.googleClientId;
}
