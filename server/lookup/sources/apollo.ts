import { config } from '../../config.ts';
import { postJson } from '../../http.ts';
import { cleanDomain, cleanUrl } from '../clean.ts';
import { fromHttpStatus, NEEDS_EMAIL, type Source } from '../source.ts';

/** Apollo: a person and their company, matched by email. Needs APOLLO_API_KEY (free accounts must sign up with a work email). */
export const apollo: Source = {
  name: 'apollo',
  phase: 'fast',
  rank: 78,
  isAvailable: () => Boolean(config.keys.apollo),
  needs: 'APOLLO_API_KEY',
  async run(profile, signal) {
    if (!profile.email) return NEEDS_EMAIL;
    const query = new URLSearchParams({ email: profile.email, reveal_personal_emails: 'false', reveal_phone_number: 'false' });
    const headers = { 'x-api-key': config.keys.apollo, 'Cache-Control': 'no-cache' };
    const response = await postJson(`https://api.apollo.io/api/v1/people/match?${query}`, {}, headers, signal);
    if (response.status === 403) return { status: 'error', note: "this Apollo account can't use enrichment (it needs a work-email or paid account)" };
    if (response.status !== 200) return fromHttpStatus(response.status);

    const person = response.data?.person;
    const confidence = person?.match_confidence ?? response.data?.match_confidence;
    const confidenceNote = confidence ? `match confidence ${confidence}` : undefined;
    if (!person || confidence === 'none' || confidence === 'low') return { status: 'no_match', note: confidenceNote };

    const company = person.organization ?? {};
    return {
      status: 'matched',
      note: confidenceNote,
      patch: {
        title: person.title,
        headline: person.headline,
        seniority: person.seniority,
        company: company.name,
        companyDomain: cleanDomain(company.primary_domain || company.website_url),
        companySize: company.estimated_num_employees ? String(company.estimated_num_employees) : undefined,
        companyDescription: company.short_description,
        industry: company.industry,
        location: { city: person.city, region: person.state, country: person.country },
        linkedinUrl: cleanUrl(person.linkedin_url),
        socials: { linkedin: person.linkedin_url, x: person.twitter_url, github: person.github_url, facebook: person.facebook_url },
      },
    };
  },
};
