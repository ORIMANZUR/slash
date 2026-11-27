import type { ChatMessage } from '../ai/client.ts';
import type { PageSummary, SectionRequest, Site, SiteImage, VisitContext, VisitorProfile } from '../types.ts';
import { describeVisit, describeVisitor } from './describe.ts';
import { finalCheck, kitInstructions, ownCssInstructions } from './instructions.ts';
import { imagesForSection } from './site-images.ts';

export interface PromptInput {
  site: Site;
  page: PageSummary;
  section: SectionRequest;
  visitor: VisitorProfile;
  visit?: VisitContext;
  aiImagesOn: boolean;
}

/**
 * The request for one section: standing instructions (system), then everything about this page,
 * this section and this visitor (user), in this order:
 *
 *   SITE, KIT or THEME, SITE RULES, PAGE and its OTHER SECTIONS, YOUR SECTION and its GOAL,
 *   IMAGES, SOURCE OF TRUTH, VISITOR, THIS VISIT, and a final self-check.
 */
export function buildMessages(input: PromptInput): ChatMessage[] {
  const { site, page, section, visitor, visit } = input;
  const hasKit = Boolean(site.kit?.guide);
  const system = hasKit ? kitInstructions(site.writing.targetTokens) : ownCssInstructions(site.writing.targetTokens);

  const blocks = [
    `SITE: ${site.name}: ${site.description}`,
    hasKit ? `DESIGN KIT (classes available inside your section)\n${site.kit!.guide}` : `THEME (the site's look)\n${JSON.stringify(site.theme)}`,
    site.rules.length ? `SITE RULES:\n${site.rules.map((rule) => `- ${rule}`).join('\n')}` : '',
    pageBlock(page, section.id),
    `YOUR SECTION: "${section.id}"\nGOAL: ${section.goal}`,
    `IMAGES:\n${imageInstructions(input, hasKit)}`,
    `SOURCE OF TRUTH (${section.truth ? 'this section' : 'the page'}):\n${asText(section.truth ?? page.truth ?? site.truth ?? {})}`,
    `VISITOR:\n${describeVisitor(visitor).join('\n')}`,
    describeVisit(visit).length ? `THIS VISIT:\n${describeVisit(visit).join('\n')}` : '',
    finalCheck(section.id, hasKit),
  ];

  return [
    { role: 'system', content: system },
    { role: 'user', content: blocks.filter(Boolean).join('\n\n') },
  ];
}

/** The page, and the other sections' goals, so this section doesn't do their job. */
function pageBlock(page: PageSummary, sectionId: string): string {
  const lines = [`PAGE: ${page.title ?? ''}${page.url ? ` (${page.url})` : ''}`];
  const others = (page.sections ?? []).filter((s) => s.id !== sectionId && typeof s.goal === 'string').slice(0, 12);
  if (others.length) {
    lines.push('OTHER SECTIONS ON THIS PAGE (written at the same time by other designers; don\'t do their job):');
    for (const other of others) lines.push(`- ${other.id}: ${other.goal.slice(0, 240)}`);
  }
  return lines.join('\n');
}

/** Which images this section may use, and how to place them (the kit has frames for them). */
function imageInstructions(input: PromptInput, hasKit: boolean): string {
  const { images, mayAskForPhoto } = imagesForSection(input.site, input.page, input.section.id, input.aiImagesOn);
  const lines: string[] = [];
  if (images.length) {
    const frame = hasKit ? '<figure class="slash-media">' : '<figure>';
    lines.push(`The site's own images you may use (at most one; no other section uses it). Use one only if it carries your idea, as ${frame}<img src="URL" width="W" height="H" alt="…"></figure>, and give it real space:`);
    for (const image of images) lines.push(describeImage(image));
  }
  if (mayAskForPhoto) {
    const frame = hasKit ? '<figure class="slash-photo slash-photo--wide">' : '<figure>';
    const shapes = hasKit ? ' (or slash-photo--tall, slash-photo--square)' : '';
    lines.push(
      `${images.length ? 'Instead, ' : ''}a photograph made for this visitor is possible: one real scene from their world (their place of work, their craft, the people they serve; never text, logos or screens), as ${frame}<img data-slash-image="what to photograph: subject, setting, light, mood" alt="…"></figure>${shapes}, with no src. It arrives 10 to 20 seconds after your section, so use it only where a real scene matters. At most one image in total.`,
    );
  }
  return lines.length ? lines.join('\n') : 'None for this section: let type and composition carry it.';
}

function describeImage(image: SiteImage): string {
  return `- ${image.url} (${image.width}x${image.height}): ${image.shows}`;
}

function asText(truth: unknown): string {
  return typeof truth === 'string' ? truth : JSON.stringify(truth);
}
