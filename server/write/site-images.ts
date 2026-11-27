import type { PageSummary, Site, SiteImage } from '../types.ts';

/**
 * Which of the site's own images each section may use. Sections are written at the same time
 * and can't see each other, so each image is offered to ONE section only:
 *   1. first to the section whose original version shows it,
 *   2. then the rest, one each, to sections (in page order) that have none.
 * slash.js applies the same rule to what comes back, so no image appears twice on the page.
 */
export function assignImages(site: Site, sections: PageSummary['sections'] = []): Map<string, SiteImage[]> {
  const byUrl = new Map(site.images.map((image) => [image.url, image]));
  const assigned = new Map<string, SiteImage[]>();
  const used = new Set<string>();

  for (const section of sections) {
    const own = [...new Set(section.images ?? [])].filter((url) => byUrl.has(url) && !used.has(url));
    own.forEach((url) => used.add(url));
    assigned.set(section.id, own.map((url) => byUrl.get(url)!));
  }

  const unused = site.images.filter((image) => !used.has(image.url));
  for (const section of sections) {
    if (assigned.get(section.id)!.length === 0 && unused.length) assigned.set(section.id, [unused.shift()!]);
  }
  return assigned;
}

/**
 * The images one section may use, and whether it may ask for an AI photo. Only the page's first
 * section may: one photo per page is plenty, and it's the one the visitor sees first.
 */
export function imagesForSection(site: Site, page: PageSummary, sectionId: string, aiImagesOn: boolean): { images: SiteImage[]; mayAskForPhoto: boolean } {
  const sections = (page.sections ?? []).filter((s) => s && typeof s.id === 'string');
  if (!sections.some((s) => s.id === sectionId)) return { images: [], mayAskForPhoto: false };
  return {
    images: assignImages(site, sections).get(sectionId) ?? [],
    mayAskForPhoto: aiImagesOn && sections[0].id === sectionId,
  };
}
