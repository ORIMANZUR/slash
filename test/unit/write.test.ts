import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { startsLikeHtml, writeSection, type WriteStats } from '../../server/write/write.ts';
import { DANA, exampleSite, fakeAi, restore } from '../helpers.ts';

afterEach(restore);

const input = {
  site: exampleSite(),
  page: { title: 'Postloom', truth: { company: 'Postloom' }, sections: [{ id: 'pricing', goal: 'Help them pick a plan' }] },
  section: { id: 'pricing', goal: 'Help them pick a plan' },
  visitor: DANA,
};

const GOOD = '<section class="slash"><div class="slash-wrap"><h2 class="slash-h2">One plan for three studios</h2></div></section>';
const TOOL_CALL = '<tool_call>\n<function=computer_use>\n<parameter=action>\nkey\n</parameter=action></function=computer_use></tool_call>';

async function write() {
  const stats: WriteStats = { ai: '', fromCache: false, firstPieceMs: null, totalMs: 0, characters: 0 };
  let html = '';
  for await (const piece of writeSection(input, stats)) html += piece;
  return { html, stats };
}

test('a section starts with an HTML element, or it is not a section', () => {
  assert.ok(startsLikeHtml('<section class="slash">'));
  assert.ok(startsLikeHtml('\n<style>.slash .x{margin:0}</style><section'));
  assert.ok(!startsLikeHtml('<tool_call>\n<function=computer_use>'));
  assert.ok(!startsLikeHtml('<sectionx>'));
  assert.ok(!startsLikeHtml(''));
});

test('a normal reply streams straight through, without its code fences', async () => {
  const calls = fakeAi('```html\n' + GOOD + '\n```');
  const { html, stats } = await write();
  assert.equal(html.trim(), GOOD);
  assert.equal(calls(), 1);
  assert.equal(stats.retries, undefined);
  assert.ok(stats.firstPieceMs !== null);
});

test('a reply that is not HTML is never sent: the AI is asked once more', async () => {
  const calls = fakeAi(TOOL_CALL, GOOD);
  const { html, stats } = await write();
  assert.equal(html, GOOD);
  assert.equal(calls(), 2);
  assert.equal(stats.retries, 1);
});

test('not HTML twice: nothing is sent, so the page keeps the original section', async () => {
  const calls = fakeAi('I cannot help with that request.');
  let sent = '';
  await assert.rejects(async () => {
    for await (const piece of writeSection(input, { ai: '', fromCache: false, firstPieceMs: null, totalMs: 0, characters: 0 })) sent += piece;
  }, /did not answer with HTML/);
  assert.equal(sent, '');
  assert.equal(calls(), 2);
});

test('without an AI key, the built-in mock writes the section', async () => {
  const { html, stats } = await write();
  assert.equal(stats.ai, 'mock');
  assert.match(html, /Dana, the “pricing” section is yours/);
});
