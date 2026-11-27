import { chat } from '../../ai/client.ts';
import { aiMode, config } from '../../config.ts';
import { postJson } from '../../http.ts';
import type { VisitorProfile } from '../../types.ts';
import { companyDomainOf, platformOf, usernameGuesses } from '../helpers.ts';
import type { LookupContext, Source, SourceResult } from '../source.ts';

/**
 * Searches the public web for the visitor (Exa), then asks the AI which results are clearly this
 * person. Only those are used. Needs EXA_API_KEY and a real AI.
 */
interface SearchResult {
  url: string;
  title: string;
  text: string;
}

export const webSearch: Source = {
  name: 'web search',
  phase: 'deep',
  rank: 40,
  isAvailable: () => Boolean(config.keys.exa) && aiMode() === 'live',
  needs: 'EXA_API_KEY (and AI_API_KEY)',
  async run(profile, signal, context) {
    const usernames = usernameGuesses(profile.email);
    const { results, error } = await search(searchQueries(profile, usernames), signal);
    if (!results.length) return error ? { status: 'error', note: error } : { status: 'no_match' };
    return keepWhatIsThisPerson(profile, usernames, results, signal, context);
  },
};

/** Two or three searches: by name and what we know of their work or place, and by a likely username. */
function searchQueries(profile: VisitorProfile, usernames: string[]): Array<Record<string, unknown>> {
  const work = profile.company || companyDomainOf(profile.email) || profile.title || profile.industry || '';
  const place = profile.location?.city || profile.location?.country || '';
  const queries: Array<Record<string, unknown>> = [
    { query: `${profile.fullName} ${work || place}`.trim(), category: 'people', numResults: 6 },
    { query: `"${profile.fullName}" ${[work, place].filter(Boolean).join(' ')}`.trim(), numResults: 5 },
  ];
  if (usernames[0]) queries.push({ query: usernames[0], numResults: 4 });
  else if (work && place) queries.push({ query: `${profile.fullName} ${place}`, category: 'people', numResults: 4 });
  return queries;
}

async function search(queries: Array<Record<string, unknown>>, signal: AbortSignal): Promise<{ results: SearchResult[]; error: string }> {
  const responses = await Promise.allSettled(
    queries.map((query) =>
      postJson('https://api.exa.ai/search', { type: 'auto', contents: { text: { maxCharacters: 900 } }, ...query }, { 'x-api-key': config.keys.exa }, signal),
    ),
  );
  const seen = new Set<string>();
  const results: SearchResult[] = [];
  let error = '';
  for (const response of responses) {
    if (response.status !== 'fulfilled') continue;
    if (response.value.status !== 200) {
      error = `Exa HTTP ${response.value.status}`;
      continue;
    }
    for (const found of response.value.data?.results ?? []) {
      if (!found?.url || seen.has(found.url)) continue;
      seen.add(found.url);
      results.push({ url: found.url, title: String(found.title ?? '').slice(0, 160), text: String(found.text ?? '').slice(0, 900) });
    }
  }
  return { results, error };
}

/** Ask the AI which results are really this person, and what work facts they show. */
export async function keepWhatIsThisPerson(
  profile: VisitorProfile,
  usernames: string[],
  results: SearchResult[],
  signal: AbortSignal,
  context: LookupContext = {},
): Promise<SourceResult> {
  const reply = await chat([{ role: 'user', content: verificationPrompt(profile, usernames, results, context) }], {
    temperature: 0,
    maxTokens: 3000,
    reasoningEffort: 'low',
    signal,
  });
  const verdict = parseJsonObject(reply);
  if (!verdict) return { status: 'error', note: 'could not read the check' };

  const confidence = Number(verdict.confidence) || 0;
  const matched: SearchResult[] = (verdict.matches ?? []).map((m: any) => results[Number(m.result) - 1]).filter(Boolean);
  // Unsure: keep only social profiles whose address contains one of their usernames.
  const trusted = confidence >= 0.7 ? matched : matched.filter((r) => usernames.some((name) => r.url.toLowerCase().includes(name)));
  if (!trusted.length) return { status: 'no_match', note: `${results.length} results, none clearly this person` };

  const facts = confidence >= 0.7 ? (verdict.profile ?? {}) : {};
  const { socials, website } = linksFrom(trusted);
  return {
    status: 'matched',
    note: `${trusted.length} of ${results.length} results are this person (confidence ${confidence.toFixed(2)})`,
    patch: {
      headline: facts.headline,
      title: facts.title,
      company: facts.company,
      industry: facts.industry,
      about: facts.about,
      website: facts.website || website,
      location: { city: facts.city, region: facts.region, country: facts.country },
      socials,
      interests: facts.interests,
      skills: facts.skills,
    },
    urls: trusted.map((r) => r.url),
  };
}

function linksFrom(results: SearchResult[]): { socials: Record<string, string>; website?: string } {
  const socials: Record<string, string> = {};
  let website: string | undefined;
  for (const result of results) {
    const platform = platformOf(result.url);
    if (platform) socials[platform] ??= result.url;
    else website ??= result.url;
  }
  return { socials, website };
}

function verificationPrompt(profile: VisitorProfile, usernames: string[], results: SearchResult[], context: LookupContext): string {
  const known = [
    `Name: ${profile.fullName}`,
    profile.email ? `Email domain: ${profile.email.split('@')[1]}${companyDomainOf(profile.email) ? ' (their company)' : ' (personal email provider)'}` : '',
    usernames.length ? `Usernames they may use: ${usernames.join(', ')}` : '',
    profile.title || profile.company ? `Work: ${[profile.title, profile.company].filter(Boolean).join(' at ')}` : '',
    profile.industry ? `Business type: ${profile.industry}` : '',
    profile.about ? `They said about themselves: ${profile.about}` : '',
    profile.location?.city || profile.location?.country
      ? `Area (approximate, from their connection or a profile): ${[profile.location.city, profile.location.region, profile.location.country].filter(Boolean).join(', ')}`
      : '',
    context.timezone ? `Their browser's timezone: ${context.timezone}` : '',
    context.language ? `Their browser's language: ${context.language}` : '',
    profile.socials ? `Known profiles: ${Object.values(profile.socials).join(', ')}` : '',
  ].filter(Boolean);

  return `You check public web results about ONE specific person, so a website can be personalized for them.

THE PERSON (verified):
${known.map((line) => `- ${line}`).join('\n')}

RESULTS:
${results.map((r, i) => `[${i + 1}] ${r.url}\n${r.title}\n${r.text.replace(/\s+/g, ' ')}`).join('\n\n')}

RULES
- The name matches when it is the same name, including spelling variants and transliterations (Mariana/Marianna, Jon/John, a Hebrew or Arabic name and its English form).
- A result is about this person only if the name matches AND at least one other detail fits: work, company or its domain, business type, area (city, region or country; the timezone hints at the country), a username, or a known profile. A username in a social profile URL also counts.
- A distinctive name (one few people share) also counts when every result with that name describes the same one person and nothing contradicts what is known. Use confidence 0.7 to 0.8 for that case.
- Same common name with nothing else in common, or several different people who fit equally: NOT a match.
- From matching results, extract only work and public business information: job title, company, what their business does, industry, a short public headline or bio, website, public social profile URLs, professional interests or skills, and city/region/country.
- Never extract phone numbers, email addresses, street or home addresses, birth date or age, family members, health, religion, politics, ethnicity, sexuality, finances, or anything private.
- If nothing clearly matches, return no matches and confidence 0.

Reply with JSON only:
{"matches":[{"result":1,"platform":"linkedin|instagram|tiktok|youtube|x|facebook|github|website|other","why":"short reason"}],"profile":{"headline":"","title":"","company":"","industry":"","about":"","website":"","city":"","region":"","country":"","interests":[],"skills":[]},"confidence":0.0}`;
}

/** The first {...} in the text, parsed, or null. Models sometimes wrap JSON in prose or code fences. */
function parseJsonObject(text: string): any {
  try {
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {
    return null;
  }
}
