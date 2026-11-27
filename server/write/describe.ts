import type { VisitContext, VisitorProfile } from '../types.ts';

/** Who the visitor is, in plain lines for the AI. Their email and exact address are never included. */
export function describeVisitor(visitor: VisitorProfile): string[] {
  const lines = [`- Name: ${visitor.fullName} (first name: ${visitor.firstName})`];
  if (visitor.headline) lines.push(`- Headline: ${visitor.headline}`);
  if (visitor.title || visitor.company) lines.push(`- Work: ${[visitor.title, visitor.company].filter(Boolean).join(' at ')}`);
  if (visitor.seniority) lines.push(`- Seniority: ${visitor.seniority}`);
  if (visitor.industry) lines.push(`- Business type: ${visitor.industry}`);
  if (visitor.companyDescription) lines.push(`- Their company: ${visitor.companyDescription}${visitor.companySize ? ` (${visitor.companySize} people)` : ''}`);
  if (visitor.about) lines.push(`- About them: ${visitor.about}`);

  const presence = [...Object.keys(visitor.socials ?? {}), ...(visitor.website ? ['own website'] : [])];
  if (presence.length) lines.push(`- Public presence: ${[...new Set(presence)].join(', ')}`);
  for (const account of visitor.audience ?? []) lines.push(`- ${describeAudience(account)}`);

  if (visitor.interests?.length) lines.push(`- Interests: ${visitor.interests.join(', ')}`);
  if (visitor.skills?.length) lines.push(`- Skills: ${visitor.skills.join(', ')}`);

  const area = [visitor.location?.city, visitor.location?.region, visitor.location?.country].filter(Boolean).join(', ');
  if (area) lines.push(`- Area (context only, do not display): ${area}`);

  if (!visitor.title && !visitor.company && !visitor.about && !visitor.industry && !visitor.headline)
    lines.push('- Nothing else is known yet: design for a curious first-time visitor and make it easy to see who this is for.');
  return lines;
}

/** How they arrived and on what, in plain lines for the AI. */
export function describeVisit(visit?: VisitContext): string[] {
  if (!visit) return [];
  const lines: string[] = [];
  if (visit.device) lines.push(`- Device: ${visit.device}${visit.viewportWidth ? `, screen ${Math.round(visit.viewportWidth)}px wide` : ''}`);
  if (visit.localTime) lines.push(`- Their local time: ${visit.localTime}`);
  const from = hostnameOf(visit.referrer);
  if (from) lines.push(`- Arrived from: ${from}`);

  const utm = visit.utm ?? {};
  const campaign = [utm.utm_source, utm.utm_medium, utm.utm_campaign].filter(Boolean).join(' / ');
  if (campaign) lines.push(`- Campaign: ${campaign}`);
  if (utm.utm_term) lines.push(`- Searched for: "${utm.utm_term}"`);
  if (visit.language) lines.push(`- Language: ${visit.language}`);
  return lines;
}

function describeAudience(account: NonNullable<VisitorProfile['audience']>[number]): string {
  const size = account.followers != null ? `${account.followers.toLocaleString('en-US')} followers` : 'active';
  return `${account.platform}: ${size}${account.verified ? ', verified' : ''}${account.bio ? `; bio: ${account.bio}` : ''}`;
}

function hostnameOf(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}
