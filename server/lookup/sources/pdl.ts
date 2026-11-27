import { config } from '../../config.ts';
import { getJson } from '../../http.ts';
import { cleanDomain, cleanUrl } from '../clean.ts';
import { fromHttpStatus, NEEDS_EMAIL, type Source } from '../source.ts';

/** People Data Labs: a licensed dataset of work profiles, matched by email. Needs PDL_API_KEY. */
export const pdl: Source = {
  name: 'pdl',
  phase: 'fast',
  rank: 80,
  isAvailable: () => Boolean(config.keys.pdl),
  needs: 'PDL_API_KEY',
  async run(profile, signal) {
    if (!profile.email) return NEEDS_EMAIL;
    const query = new URLSearchParams({ email: profile.email, min_likelihood: '6', titlecase: 'true' });
    const response = await getJson(`https://api.peopledatalabs.com/v5/person/enrich?${query}`, { 'X-Api-Key': config.keys.pdl }, signal);
    const person = response.data?.data;
    if (response.status !== 200 || !person) return fromHttpStatus(response.status);
    return {
      status: 'matched',
      note: response.data.likelihood ? `likelihood ${response.data.likelihood}/10` : undefined,
      patch: {
        title: person.job_title,
        seniority: Array.isArray(person.job_title_levels) ? person.job_title_levels[0] : undefined,
        company: person.job_company_name,
        companyDomain: cleanDomain(person.job_company_website),
        companySize: person.job_company_size,
        industry: person.job_company_industry || person.industry,
        headline: person.headline,
        about: person.summary,
        location: { city: person.location_locality, region: person.location_region, country: person.location_country },
        linkedinUrl: cleanUrl(person.linkedin_url),
        socials: { linkedin: person.linkedin_url, x: person.twitter_url, facebook: person.facebook_url, github: person.github_url },
        skills: person.skills,
        interests: person.interests,
      },
    };
  },
};
