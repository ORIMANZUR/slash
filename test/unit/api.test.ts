import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { createApp } from '../../server/app.ts';
import { config } from '../../server/config.ts';
import { restore } from '../helpers.ts';

/** The HTTP API, called the way slash.js calls it (in mock mode, with no outside requests). */
const app = createApp();

function post(path: string, body: object, headers: Record<string, string> = {}) {
  return app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
}

beforeEach(() => {
  config.ai.apiKey = '';
  config.ai.mock = '';
  globalThis.fetch = (async () => {
    throw new Error('no outside requests in this test');
  }) as typeof fetch;
});
afterEach(restore);

test('GET /api/config returns the public settings, never keys', async () => {
  config.ai.apiKey = 'sk-test-secret-value';
  config.keys.rb2b = 'rb2b-test-secret-value';
  const response = await app.request('/api/config?site=example');
  assert.equal(response.status, 200);
  const json: any = await response.json();
  assert.equal(json.site.id, 'example');
  assert.equal(json.theme.accent, '#5B4BFF');
  assert.doesNotMatch(JSON.stringify(json), /secret-value/);
  assert.equal((await app.request('/api/config?site=nope')).status, 404);
});

test('an unknown visitor is not identified without the IP lookup', async () => {
  const json: any = await (await post('/api/identify', { site: 'example', visitorId: 'v-unknown-1' })).json();
  assert.equal(json.profile, null);
});

test('the welcome card identifies the visitor, who is then known on the next visit', async () => {
  const visitorId = 'v-test-welcome-card';
  const named: any = await (await post('/api/identify/name', { site: 'example', visitorId, fullName: 'Dana Cohen', businessType: 'Fitness & wellness' })).json();
  assert.equal(named.profile.firstName, 'Dana');

  const again: any = await (await post('/api/identify', { site: 'example', visitorId })).json();
  assert.equal(again.profile.fullName, 'Dana Cohen');
  assert.equal(again.trace[0].step, 'returning visitor');

  await post('/api/forget', { site: 'example', visitorId });
  const forgotten: any = await (await post('/api/identify', { site: 'example', visitorId })).json();
  assert.equal(forgotten.profile, null);
});

test('POST /api/write streams the section as HTML', async () => {
  const visitorId = 'v-test-write';
  await post('/api/identify/name', { site: 'example', visitorId, fullName: 'Dana Cohen' });
  const response = await post('/api/write', {
    site: 'example',
    visitorId,
    page: { title: 'Postloom', sections: [{ id: 'hero', goal: 'Make them want to try it' }] },
    section: { id: 'hero', goal: 'Make them want to try it' },
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /text\/html/);
  assert.match(await response.text(), /^<style>|^<section/);
});

test('POST /api/write needs a goal and a known visitor', async () => {
  assert.equal((await post('/api/write', { site: 'example', section: { id: 'hero', goal: '' } })).status, 400);
  assert.equal((await post('/api/write', { site: 'example', visitorId: 'v-nobody', section: { id: 'hero', goal: 'x' } })).status, 400);
});

test('only allowed websites may call the API, and each IP is rate limited', async () => {
  config.security.allowedOrigins = ['https://shop.example'];
  const blocked = await post('/api/identify', { site: 'example', visitorId: 'v-origin-1' }, { Origin: 'https://evil.example' });
  assert.equal(blocked.status, 403);
  const allowed = await post('/api/identify', { site: 'example', visitorId: 'v-origin-1' }, { Origin: 'https://shop.example' });
  assert.equal(allowed.status, 200);

  config.security.allowedOrigins = [];
  config.security.requestsPerMinute = 2;
  const statuses = [];
  for (let i = 0; i < 3; i++) statuses.push((await post('/api/identify', { site: 'example', visitorId: 'v-rate-2' }, { 'X-Forwarded-For': '198.51.100.7' })).status);
  assert.deepEqual(statuses, [200, 200, 429]);
});
