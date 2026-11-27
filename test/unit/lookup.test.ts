import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { cleanDomain, cleanPatch, cleanText, cleanUrl } from '../../server/lookup/clean.ts';
import { companyDomainOf, parseLocation, platformOf, usernameGuesses } from '../../server/lookup/helpers.ts';
import { mergeInto, startingRanks } from '../../server/lookup/merge.ts';
import { keepWhatIsThisPerson } from '../../server/lookup/sources/web-search.ts';
import type { VisitorProfile } from '../../server/types.ts';
import { config } from '../../server/config.ts';
import { restore } from '../helpers.ts';

afterEach(restore);

// ── Cleaning: only work facts and public profiles are kept ───────────────────

test('emails and phone numbers are scrubbed from free text', () => {
  assert.equal(cleanText('Coach. Write to dana@studio.com or call +1 (305) 555-0199 today'), 'Coach. Write to or call today');
  assert.equal(cleanText('Founded in 2019, 12 coaches'), 'Founded in 2019, 12 coaches');
});

test('long text is cut at a sentence when it can be', () => {
  const text = 'First sentence here. Second sentence that runs on and on and on.';
  assert.equal(cleanText(text, 30), 'First sentence here.');
  assert.equal(cleanText('one two three four five six', 12), 'one two…');
});

test('URLs and domains are normalized', () => {
  assert.equal(cleanUrl('example.com/about/#team'), 'https://example.com/about');
  assert.equal(cleanUrl('not a url'), undefined);
  assert.equal(cleanDomain('https://www.Example.com/about'), 'example.com');
  assert.equal(cleanDomain('localhost'), undefined);
});

test('a patch keeps only known fields, cleaned', () => {
  const patch = cleanPatch({
    title: '  Head   coach ',
    website: 'northside.fit',
    socials: { Instagram: 'instagram.com/northside', 'bad platform!': 'x.com/a' },
    interests: ['running', 'running', 'yoga'],
    phone: '+1 305 555 0199',
  } as any);
  assert.deepEqual(patch, {
    title: 'Head coach',
    website: 'https://northside.fit',
    socials: { instagram: 'https://instagram.com/northside' },
    interests: ['running', 'yoga'],
  });
});

// ── Helpers ──────────────────────────────────────────────────────────────────

test('a company domain comes from a work email only', () => {
  assert.equal(companyDomainOf('dana@northside.fit'), 'northside.fit');
  assert.equal(companyDomainOf('someone@gmail.com'), undefined);
  assert.equal(companyDomainOf('dana@yahoo.co.uk'), undefined);
});

test('username guesses come from the email, never from shared inboxes', () => {
  assert.deepEqual(usernameGuesses('slash.tester88@gmail.com'), ['slash.tester88', 'slashtester88', 'slash.tester']);
  assert.deepEqual(usernameGuesses('info@northside.fit'), []);
});

test('locations and platforms are read from plain text', () => {
  assert.deepEqual(parseLocation('Miami, Florida, United States'), { city: 'Miami', region: 'Florida', country: 'United States' });
  assert.deepEqual(parseLocation('Tel Aviv, Israel'), { city: 'Tel Aviv', country: 'Israel' });
  assert.equal(platformOf('https://www.instagram.com/dana'), 'instagram');
  assert.equal(platformOf('https://x.com/dana'), 'x');
  assert.equal(platformOf('https://northside.fit'), undefined);
});

// ── Merging: more trusted sources win, the visitor's own words win over all ──

test('a field is filled when empty and replaced only by a more trusted source', () => {
  const profile: VisitorProfile = { fullName: 'Dana Cohen', firstName: 'Dana', industry: 'Fitness', foundBy: 'welcome-card' };
  const ranks = startingRanks(profile);
  mergeInto(profile, { title: 'Coach', industry: 'Health' }, { name: 'gravatar', rank: 20 }, ranks);
  mergeInto(profile, { title: 'Head coach' }, { name: 'pdl', rank: 60 }, ranks, 'https://pdl.example');
  mergeInto(profile, { title: 'Trainer' }, { name: 'web-search', rank: 30 }, ranks);

  assert.equal(profile.industry, 'Fitness', 'what the visitor said is kept');
  assert.equal(profile.title, 'Head coach');
  assert.deepEqual(profile.sources, [{ field: 'title', source: 'pdl', url: 'https://pdl.example' }]);
});

test('lists add up, and a LinkedIn social becomes the LinkedIn URL', () => {
  const profile: VisitorProfile = { fullName: 'Dana Cohen', firstName: 'Dana', interests: ['yoga'], foundBy: 'google' };
  const ranks = startingRanks(profile);
  mergeInto(profile, { interests: ['running', 'yoga'], socials: { linkedin: 'https://linkedin.com/in/dana' } }, { name: 'web-search', rank: 30 }, ranks);
  assert.deepEqual(profile.interests, ['yoga', 'running']);
  assert.equal(profile.linkedinUrl, 'https://linkedin.com/in/dana');
});

// ── Web search: the AI decides which results are really this person ──────────

const RESULTS = [
  { url: 'https://www.instagram.com/danacohen88', title: 'Dana Cohen (@danacohen88)', text: 'Coach in Miami' },
  { url: 'https://www.linkedin.com/in/someone-else', title: 'Dana Cohen - Accountant', text: 'Accountant in Ohio' },
];

function aiVerdict(verdict: object) {
  config.ai.apiKey = 'test-key';
  globalThis.fetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(verdict) } }] }), { status: 200 })) as typeof fetch;
}

test('a confident match keeps the results and the facts they show', async () => {
  aiVerdict({ confidence: 0.9, matches: [{ result: 1 }], profile: { title: 'Coach', city: 'Miami' } });
  const result = await keepWhatIsThisPerson({ fullName: 'Dana Cohen', firstName: 'Dana', foundBy: 'google' }, ['danacohen88'], RESULTS, AbortSignal.timeout(5000));
  assert.equal(result.status, 'matched');
  assert.equal(result.patch?.title, 'Coach');
  assert.equal(result.patch?.socials?.instagram, 'https://www.instagram.com/danacohen88');
});

test('an unsure match keeps only profiles whose address has their username, and no facts', async () => {
  aiVerdict({ confidence: 0.4, matches: [{ result: 1 }, { result: 2 }], profile: { title: 'Accountant' } });
  const result = await keepWhatIsThisPerson({ fullName: 'Dana Cohen', firstName: 'Dana', foundBy: 'google' }, ['danacohen88'], RESULTS, AbortSignal.timeout(5000));
  assert.equal(result.status, 'matched');
  assert.equal(result.patch?.title, undefined);
  assert.deepEqual(result.urls, ['https://www.instagram.com/danacohen88']);
});
