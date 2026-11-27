import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMessages } from '../../server/write/prompt.ts';
import { assignImages, imagesForSection } from '../../server/write/site-images.ts';
import type { PageSummary } from '../../server/types.ts';
import { DANA, exampleSite } from '../helpers.ts';

const site = exampleSite();
const page: PageSummary = {
  title: 'Postloom',
  truth: { product: 'Postloom schedules social posts' },
  sections: [
    { id: 'hero', goal: 'Make them want to try it', images: [site.images[0]?.url] },
    { id: 'features', goal: 'Show what it does for them' },
    { id: 'pricing', goal: 'Help them pick a plan' },
  ],
};

function userMessage(sectionId: string, extra: Partial<Parameters<typeof buildMessages>[0]> = {}) {
  const section = { ...page.sections!.find((s) => s.id === sectionId)! };
  return buildMessages({ site, page, section, visitor: DANA, aiImagesOn: false, ...extra })[1].content;
}

test('the prompt gives the goal, not a layout, and the other sections so it does not repeat them', () => {
  const text = userMessage('features');
  assert.match(text, /YOUR SECTION: "features"\nGOAL: Show what it does for them/);
  assert.match(text, /- hero: Make them want to try it/);
  assert.match(text, /- pricing: Help them pick a plan/);
  assert.doesNotMatch(text, /- features:/);
});

test('the visitor and the source of truth are both in it', () => {
  const text = userMessage('pricing');
  assert.match(text, /VISITOR:[\s\S]*Dana Cohen/);
  assert.match(text, /SOURCE OF TRUTH \(the page\):[\s\S]*Postloom schedules social posts/);
});

test('a section’s own truth replaces the page’s', () => {
  const text = userMessage('pricing', { section: { id: 'pricing', goal: 'Help them pick a plan', truth: { plans: 'Solo $12, Team $39' } } });
  assert.match(text, /SOURCE OF TRUTH \(this section\):[\s\S]*Solo \$12, Team \$39/);
  assert.doesNotMatch(text, /Postloom schedules social posts/);
});

test('with the kit, the prompt carries the kit guide; without it, the theme', () => {
  assert.match(userMessage('hero'), /DESIGN KIT/);
  const text = buildMessages({ site: { ...site, kit: null }, page, section: page.sections![0], visitor: DANA, aiImagesOn: false })[1].content;
  assert.match(text, /THEME \(the site's look\)/);
  assert.doesNotMatch(text, /DESIGN KIT/);
});

test('each image goes to one section only: its own first, then one each to sections without any', () => {
  const images = ['/a.png', '/b.png', '/c.png'].map((url) => ({ url, width: 800, height: 600, shows: 'a photo' }));
  const assigned = assignImages({ ...site, images }, [
    { id: 'one', goal: '', images: ['/b.png'] },
    { id: 'two', goal: '', images: ['/b.png'] },
    { id: 'three', goal: '' },
  ]);
  assert.deepEqual(assigned.get('one')?.map((i) => i.url), ['/b.png']);
  assert.deepEqual(assigned.get('two')?.map((i) => i.url), ['/a.png']);
  assert.deepEqual(assigned.get('three')?.map((i) => i.url), ['/c.png']);
});

test('only the first section may ask for an AI photo', () => {
  assert.equal(imagesForSection(site, page, 'hero', true).mayAskForPhoto, true);
  assert.equal(imagesForSection(site, page, 'pricing', true).mayAskForPhoto, false);
  assert.equal(imagesForSection(site, page, 'hero', false).mayAskForPhoto, false);
});
