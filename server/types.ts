/**
 * The shapes that move through Slash. Read this file first: every other file talks in these terms.
 *
 *   Site            your website's settings (sites/<id>/site.json)
 *   VisitorProfile  who is looking at the page, as far as Slash knows
 *   VisitContext    what the browser can tell about this visit (no identity needed)
 *   SectionRequest  one section of the page, with the goal you gave it
 *   PageSummary     the whole page, so each section knows its part
 */

// ── The visitor ──────────────────────────────────────────────────────────────

/** How Slash found the visitor. */
export type FoundBy = 'rb2b' | '1lookup' | 'google' | 'welcome-card';

/** Who the visitor is. Only the name is required; everything else is filled in when it's known. */
export interface VisitorProfile {
  fullName: string;
  firstName: string;
  lastName?: string;
  email?: string;
  picture?: string;

  // Their work
  title?: string;
  seniority?: string;
  company?: string;
  companyDomain?: string;
  companyDescription?: string;
  companySize?: string;
  industry?: string;

  // In their own words, or from a public profile
  about?: string;
  headline?: string;
  interests?: string[];
  skills?: string[];

  // Where they are and where they're found online
  location?: Location;
  website?: string;
  linkedinUrl?: string;
  /** Public social profiles: platform → URL. */
  socials?: Record<string, string>;
  /** Public audience on social platforms. */
  audience?: Audience[];

  /** Where each field came from, e.g. { field: 'title', source: 'apollo' }. */
  sources?: FieldSource[];
  foundBy: FoundBy;
  confidence?: number;
}

export interface Location {
  city?: string;
  region?: string;
  country?: string;
}

export interface Audience {
  platform: string;
  handle?: string;
  followers?: number;
  verified?: boolean;
  bio?: string;
}

export interface FieldSource {
  field: string;
  source: string;
  url?: string;
}

/** What the browser knows about this visit, with no identity needed. */
export interface VisitContext {
  url?: string;
  referrer?: string;
  utm?: Record<string, string>;
  device?: 'mobile' | 'desktop';
  viewportWidth?: number;
  language?: string;
  timezone?: string;
  localTime?: string;
}

/** One step of finding or looking up a visitor. Shown in logs and in `window.Slash.state`. */
export interface TraceStep {
  step: string;
  status: 'matched' | 'no_match' | 'skipped' | 'error' | 'timeout' | 'dismissed' | 'unavailable';
  ms?: number;
  note?: string;
}

// ── The page ─────────────────────────────────────────────────────────────────

/** One section the page marked with data-slash and data-slash-goal. */
export interface SectionRequest {
  id: string;
  goal: string;
  /** The section's own facts. When missing, the page's facts are used. */
  truth?: unknown;
}

/** The whole page, as the browser describes it. */
export interface PageSummary {
  url?: string;
  title?: string;
  /** Facts about the business for the whole page. */
  truth?: unknown;
  /** Every section with its goal, so each one knows its part. */
  sections?: Array<{ id: string; goal: string; /** The site's images its original version shows. */ images?: string[] }>;
}

// ── The site ─────────────────────────────────────────────────────────────────

/** A site's settings, read from sites/<id>/site.json with every default filled in (see sites.ts). */
export interface Site {
  id: string;
  name: string;
  /** One or two sentences about the business. */
  description: string;
  /** Facts used when the page has none of its own. */
  truth?: unknown;
  /** Your rules, added to every request, e.g. "The main button links to #signup". */
  rules: string[];
  theme: Theme;
  /** The design kit the AI builds with, or null to let it write its own CSS. */
  kit: Kit | null;
  /** Your own images (product screenshots, photos) the AI may place. */
  images: SiteImage[];
  identify: IdentifySettings;
  writing: WritingSettings;
  aiImages: { enabled: boolean; style?: string };
}

/** The look, as a few inputs. The design kit derives everything else from them. */
export interface Theme {
  /** Any CSS color: buttons, highlights and tints. */
  accent: string;
  /** The neutrals: cool greys or warm paper. */
  palette: 'cool' | 'warm';
  /** The headline typeface. */
  voice: 'sans' | 'serif';
  /** Corner radii and button shape. */
  shape: 'sharp' | 'soft' | 'round';
  /** All type sizes. */
  scale: 'regular' | 'large';
}

export interface Kit {
  /** Stylesheets added to every section the AI writes. */
  stylesheets: string[];
  /** A short guide to the kit's classes, given to the AI. */
  guide: string;
}

export interface SiteImage {
  url: string;
  width: number;
  height: number;
  /** What the image shows, in words, so the AI knows when to use it. */
  shows: string;
}

export interface IdentifySettings {
  /** IP lookup providers to try, in order. Off by default: it identifies people without asking. */
  byIp: Array<'rb2b' | '1lookup'>;
  /** The longest the IP lookup may take, all providers together. */
  byIpBudgetMs: number;
  googleOneTap: boolean;
  /**
   * How long to wait for Google before the welcome card shows too (8000 by default). Google's prompt
   * stays up, and signing in with it later still counts. 0: wait for Google however long it takes.
   */
  oneTapWaitMs: number;
  /** The card that asks for a name when nothing else worked, or false to never ask. */
  welcomeCard: WelcomeCardSettings | false;
  lookup: LookupSettings;
}

/** Texts and options of the welcome card. All optional: sensible defaults are built in. */
export interface WelcomeCardSettings {
  position?: 'bottom-left' | 'bottom-right' | 'bottom-center';
  emoji?: string;
  title?: string;
  subtitle?: string;
  namePlaceholder?: string;
  businessLabel?: string;
  /** One-tap choices. A "Something else" choice with a text box is always added. */
  businessTypes?: string[];
  otherLabel?: string;
  otherPlaceholder?: string;
  submit?: string;
  skip?: string;
  /** "Not now" hides the card for this many days. */
  snoozeDays?: number;
}

/** The deep profile search that runs once Slash knows a name or an email. */
export interface LookupSettings {
  /** Also run the slower sources (company website, web search, social profiles) in the background. */
  deep: boolean;
  /** How long sign-in waits for the fast sources before answering. */
  waitMs: number;
  /** 'full': write the sections once the whole lookup is done. 'fast': write right away, rewrite below the screen when more arrives. */
  writeAfter: 'full' | 'fast';
  /** With 'full': the longest to wait for the deep search before writing anyway. */
  maxWaitMs: number;
  /** Limit the lookup to these sources (by name). Empty: every source that has its key. */
  only: string[];
}

export interface WritingSettings {
  /** Hard limit per section. Output past it is cut off, so keep it well above targetTokens. */
  maxTokens: number;
  /** The length the AI is asked to aim for. Shorter means faster and cheaper. */
  targetTokens: number;
  temperature: number;
  /** The browser keeps the original section if writing hasn't started by then. */
  firstByteTimeoutMs: number;
  /** Reuse a written section for the same visitor for this long. 0: always write fresh. */
  cacheSeconds: number;
}
