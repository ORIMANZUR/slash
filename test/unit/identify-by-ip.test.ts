import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { config } from '../../server/config.ts';
import { identifyByIp } from '../../server/identify/by-ip.ts';
import { exampleSite, fakeFetch, restore } from '../helpers.ts';

const PUBLIC_IP = '203.0.113.42';
const base = exampleSite();
const site = exampleSite({ identify: { ...base.identify, byIp: ['rb2b', '1lookup'], byIpBudgetMs: 2500 } });

const ONELOOKUP_MATCH = {
  data: {
    classification: { matched: true },
    insights: { contact: { first_name: 'Jane', last_name: 'Doe', email: 'jane@example.com' }, geolocation: { city: 'Miami', region: 'Florida', country_code: 'US' } },
  },
};

beforeEach(() => {
  config.keys.rb2b = 'test-rb2b';
  config.keys.onelookup = 'test-1lookup';
});
afterEach(restore);

test('it is off unless the site turns it on', async () => {
  const calls = fakeFetch({});
  const result = await identifyByIp(base, PUBLIC_IP);
  assert.equal(result.profile, null);
  assert.equal(calls.length, 0);
});

test('an RB2B match stops there (1Lookup is never asked)', async () => {
  const calls = fakeFetch({
    ip_to_hem: (body) => {
      assert.equal(body.ip_address, PUBLIC_IP);
      return [200, { results: [{ md5: 'weak', score: 0.4 }, { md5: 'best', score: 0.97 }] }];
    },
    hem_to_business_profile: (body) => {
      assert.equal(body.email, 'best', 'uses the highest-scoring hashed email');
      return [200, { result: { name: 'Jane Example', title: 'VP of Marketing', company: 'Example Co', linkedin_slug: 'jane-example' } }];
    },
  });
  const result = await identifyByIp(site, PUBLIC_IP);
  assert.equal(result.profile?.fullName, 'Jane Example');
  assert.equal(result.profile?.foundBy, 'rb2b');
  assert.equal(result.profile?.linkedinUrl, 'https://www.linkedin.com/in/jane-example');
  assert.deepEqual(calls, ['ip_to_hem', 'hem_to_business_profile']);
});

test('no RB2B match: 1Lookup is next', async () => {
  fakeFetch({ ip_to_hem: () => [404, {}], 'reverse-ip-append': () => [200, ONELOOKUP_MATCH] });
  const result = await identifyByIp(site, PUBLIC_IP);
  assert.equal(result.profile?.fullName, 'Jane Doe');
  assert.equal(result.profile?.foundBy, '1lookup');
  assert.equal(result.profile?.location?.city, 'Miami');
  assert.deepEqual(result.trace.map((t) => [t.step, t.status]), [['rb2b', 'no_match'], ['1lookup', 'matched']]);
});

test('a missing key is skipped and an error is not fatal', async () => {
  config.keys.rb2b = '';
  fakeFetch({ 'reverse-ip-append': () => [500, {}] });
  const result = await identifyByIp(site, PUBLIC_IP);
  assert.equal(result.profile, null);
  assert.deepEqual(result.trace.map((t) => [t.step, t.status]), [['rb2b', 'skipped'], ['1lookup', 'error']]);
});

test('a slow provider is cut off at the time budget', async () => {
  globalThis.fetch = (async (_url: string, init: any) =>
    new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))) as typeof fetch;
  const quick = exampleSite({ identify: { ...site.identify, byIpBudgetMs: 300 } });
  const keepAlive = setTimeout(() => {}, 5000); // timeout signals don't keep the test process alive on their own
  const startedAt = Date.now();
  const result = await identifyByIp(quick, PUBLIC_IP);
  clearTimeout(keepAlive);
  assert.ok(Date.now() - startedAt < 1000);
  assert.equal(result.trace[0].status, 'timeout');
});

test('local and private IPs are never sent to the paid providers', async () => {
  const calls = fakeFetch({});
  const result = await identifyByIp(site, '192.168.1.20');
  assert.equal(result.profile, null);
  assert.equal(calls.length, 0);
  assert.ok(result.trace.every((t) => t.status === 'skipped'));
});
