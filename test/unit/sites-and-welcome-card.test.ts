import assert from 'node:assert/strict';
import { test } from 'node:test';
import { profileFromWelcomeCard } from '../../server/identify/welcome-card.ts';
import { getSite } from '../../server/sites.ts';

test('a site id must be a simple folder name', () => {
  assert.equal(getSite('../etc'), null);
  assert.equal(getSite('no-such-site'), null);
  assert.equal(getSite(42), null);
  assert.equal(getSite('example')?.id, 'example');
});

test('missing settings get safe defaults: IP lookup is off', () => {
  const site = getSite('example')!;
  assert.deepEqual(site.identify.byIp, []);
  assert.equal(site.writing.firstByteTimeoutMs, 15000);
  assert.ok(site.kit?.guide.includes('slash-'), 'the built-in kit guide is loaded');
  assert.deepEqual(site.kit?.stylesheets, ['/kit/slash-kit.css', '/kit/slash-icons.css']);
});

test('the welcome card turns a name and business type into a profile', () => {
  const result = profileFromWelcomeCard({ fullName: '  Dana   Cohen ', businessType: 'Fitness & wellness' });
  assert.ok('profile' in result);
  assert.deepEqual(result.profile, {
    fullName: 'Dana Cohen',
    firstName: 'Dana',
    lastName: 'Cohen',
    industry: 'Fitness & wellness',
    about: undefined,
    foundBy: 'welcome-card',
  });
});

test('the welcome card needs a name', () => {
  assert.deepEqual(profileFromWelcomeCard({ fullName: 'D' }), { error: 'Please enter your name' });
  assert.deepEqual(profileFromWelcomeCard({}), { error: 'Please enter your name' });
});
