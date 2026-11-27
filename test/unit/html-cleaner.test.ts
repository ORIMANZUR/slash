import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHtmlCleaner } from '../../server/write/html-cleaner.ts';

function clean(pieces: string[]): string {
  const cleaner = createHtmlCleaner();
  return (pieces.map((piece) => cleaner.push(piece)).join('') + cleaner.flush()).trimEnd();
}

test('plain HTML passes through untouched', () => {
  assert.equal(clean(['<style>.slash{}</style>', '<section class="slash">Hi</section>']), '<style>.slash{}</style><section class="slash">Hi</section>');
});

test('code fences are removed, even when split across pieces', () => {
  assert.equal(clean(['``', '`html\n<section>', 'Hi</section>\n`', '``']), '<section>Hi</section>');
});

test('words before the first tag are dropped', () => {
  assert.equal(clean(['Sure! Here is the section:\n\n', '<section>x</section>']), '<section>x</section>');
});

test('<think> blocks are removed, including split and unclosed ones', () => {
  assert.equal(clean(['<thi', 'nk>planning…</th', 'ink><section>ok</section>']), '<section>ok</section>');
  assert.equal(clean(['<section>a</section><think>never closed']), '<section>a</section>');
});

test('it streams: each piece comes out right away, except what could start a marker', () => {
  const cleaner = createHtmlCleaner();
  assert.equal(cleaner.push('<section>'), '<section>');
  assert.equal(cleaner.push('hello'), 'hello');
  assert.equal(cleaner.push('</section>`'), '</section>'); // the backtick is held: it could start a fence
  assert.equal(cleaner.flush(), '`'); // at the very end it's real content
});
