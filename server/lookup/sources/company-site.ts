import { companyDomainOf, decodeEntities, network } from '../helpers.ts';
import type { Source } from '../source.ts';

/** What the visitor's company does, read from its own website's title and description. Needs a company email or domain. */
export const companySite: Source = {
  name: 'company site',
  phase: 'deep',
  rank: 50,
  isAvailable: () => true,
  async run(profile, signal) {
    const domain = profile.companyDomain || companyDomainOf(profile.email);
    if (!domain) return { status: 'skipped', note: profile.email ? 'personal email, no company domain' : 'no company domain known' };

    await network.assertPublicHost(domain);
    const response = await fetch(`https://${domain}`, { signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Slash/0.1)' } });
    if (!response.ok) return { status: 'error', note: `HTTP ${response.status}` };

    const page = (await response.text()).slice(0, 400_000);
    const title = page.match(/<title[^>]*>([^<]{2,200})<\/title>/i)?.[1];
    const description = decodeEntities(metaTag(page, 'description') || metaTag(page, 'og:description') || '');
    const siteName = decodeEntities(metaTag(page, 'og:site_name') || '');
    if (!description && !title) return { status: 'no_match' };
    return {
      status: 'matched',
      patch: { companyDomain: domain, website: `https://${domain}`, companyDescription: description || decodeEntities(title || ''), company: siteName || undefined },
      urls: [`https://${domain}`],
    };
  },
};

/** The content of <meta name="…"> or <meta property="…">, whichever order its attributes are in. */
function metaTag(page: string, name: string): string | undefined {
  return (
    page.match(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']+)["']`, 'i'))?.[1] ??
    page.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:name|property)=["']${name}["']`, 'i'))?.[1]
  );
}
