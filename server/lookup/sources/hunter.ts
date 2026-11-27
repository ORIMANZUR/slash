import { config } from '../../config.ts';
import { getJson } from '../../http.ts';
import { cleanDomain } from '../clean.ts';
import { fromHttpStatus, NEEDS_EMAIL, type Source } from '../source.ts';

/** Hunter: a person and their company, matched by email. Needs HUNTER_API_KEY. */
export const hunter: Source = {
  name: 'hunter',
  phase: 'fast',
  rank: 75,
  isAvailable: () => Boolean(config.keys.hunter),
  needs: 'HUNTER_API_KEY',
  async run(profile, signal) {
    if (!profile.email) return NEEDS_EMAIL;
    const url = `https://api.hunter.io/v2/combined/find?email=${encodeURIComponent(profile.email)}`;
    const response = await getJson(url, { 'X-API-KEY': config.keys.hunter }, signal);
    const person = response.data?.data?.person;
    const company = response.data?.data?.company;
    if (response.status !== 200 || (!person && !company)) return fromHttpStatus(response.status === 200 ? 404 : response.status);

    const job = person?.employment ?? {};
    return {
      status: 'matched',
      patch: {
        title: job.title,
        seniority: job.seniority,
        company: job.name || company?.name,
        companyDomain: cleanDomain(job.domain || company?.domain),
        companyDescription: company?.description,
        companySize: company?.metrics?.employees ? String(company.metrics.employees) : undefined,
        industry: company?.category?.industry || company?.category?.sector,
        about: person?.bio,
        website: person?.site,
        location: person?.geo ? { city: person.geo.city, region: person.geo.state, country: person.geo.countryCode || person.geo.country } : undefined,
        socials: socialsFrom(person),
      },
    };
  },
};

/** Hunter gives handles ("danacohen"); we keep full profile links. */
function socialsFrom(person: any): Record<string, string> {
  const socials: Record<string, string> = {};
  const add = (platform: string, handle: string | undefined, prefix: string) => {
    if (handle) socials[platform] = prefix + handle;
  };
  add('linkedin', person?.linkedin?.handle, 'https://www.linkedin.com/in/');
  add('x', person?.twitter?.handle, 'https://x.com/');
  add('github', person?.github?.handle, 'https://github.com/');
  add('facebook', person?.facebook?.handle, 'https://www.facebook.com/');
  return socials;
}
