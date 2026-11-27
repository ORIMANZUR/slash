import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IdentifySettings, Kit, LookupSettings, Site, Theme, WelcomeCardSettings, WritingSettings } from './types.ts';

/**
 * Each website Slash serves has a folder: sites/<id>/site.json. The id is what the page puts in
 * <script src=".../slash.js" data-site="<id>">. A site.json can be short: every missing setting
 * gets the default below. The file is read on every request, so edits apply without a restart.
 */
const SITES_DIR = join(import.meta.dirname, '..', 'sites');
const KIT_DIR = join(import.meta.dirname, '..', 'kit');

/** The built-in design kit, served by this server at /kit/. */
const SLASH_KIT_STYLESHEETS = ['/kit/slash-kit.css', '/kit/slash-icons.css'];

export function getSite(id: unknown): Site | null {
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(id)) return null;
  const folder = join(SITES_DIR, id);
  const file = join(folder, 'site.json');
  if (!existsSync(file)) return null;
  return withDefaults(id, folder, JSON.parse(readFileSync(file, 'utf8')));
}

function withDefaults(id: string, folder: string, raw: any): Site {
  return {
    id,
    name: String(raw.name ?? id),
    description: String(raw.description ?? ''),
    truth: raw.truth,
    rules: Array.isArray(raw.rules) ? raw.rules.map(String) : [],
    theme: themeFrom(raw.theme ?? {}),
    kit: kitFrom(raw.kit, folder),
    images: Array.isArray(raw.images) ? raw.images : [],
    identify: identifyFrom(raw.identify ?? {}),
    writing: writingFrom(raw.writing ?? {}),
    aiImages: { enabled: raw.aiImages?.enabled !== false, style: raw.aiImages?.style },
  };
}

function themeFrom(raw: Partial<Theme>): Theme {
  return {
    accent: raw.accent ?? '#5B4BFF',
    palette: raw.palette === 'warm' ? 'warm' : 'cool',
    voice: raw.voice === 'serif' ? 'serif' : 'sans',
    shape: raw.shape === 'sharp' || raw.shape === 'round' ? raw.shape : 'soft',
    scale: raw.scale === 'large' ? 'large' : 'regular',
  };
}

/**
 * "slash" (the default): the built-in kit.
 * { stylesheets, guide }: your own kit; the guide is a file in the site's folder.
 * "none": no kit, the AI writes its own CSS from the theme.
 */
function kitFrom(raw: unknown, siteFolder: string): Kit | null {
  if (raw === 'none' || raw === false || raw === null) return null;
  if (raw && typeof raw === 'object') {
    const custom = raw as { stylesheets?: string[]; guide?: string };
    return {
      stylesheets: custom.stylesheets ?? [],
      guide: custom.guide ? readFileSync(join(siteFolder, custom.guide), 'utf8').trim() : '',
    };
  }
  return { stylesheets: SLASH_KIT_STYLESHEETS, guide: readFileSync(join(KIT_DIR, 'guide.md'), 'utf8').trim() };
}

function identifyFrom(raw: any): IdentifySettings {
  return {
    byIp: Array.isArray(raw.byIp) ? raw.byIp.filter((p: string) => p === 'rb2b' || p === '1lookup') : [],
    byIpBudgetMs: raw.byIpBudgetMs ?? 2500,
    googleOneTap: raw.googleOneTap !== false,
    oneTapWaitMs: raw.oneTapWaitMs ?? 8000,
    welcomeCard: raw.welcomeCard === false ? false : ((raw.welcomeCard ?? {}) as WelcomeCardSettings),
    lookup: lookupFrom(raw.lookup ?? {}),
  };
}

function lookupFrom(raw: Partial<LookupSettings>): LookupSettings {
  return {
    deep: raw.deep !== false,
    waitMs: raw.waitMs ?? 1500,
    writeAfter: raw.writeAfter === 'fast' ? 'fast' : 'full',
    maxWaitMs: raw.maxWaitMs ?? 12000,
    only: Array.isArray(raw.only) ? raw.only : [],
  };
}

function writingFrom(raw: Partial<WritingSettings>): WritingSettings {
  return {
    maxTokens: raw.maxTokens ?? 4000,
    targetTokens: raw.targetTokens ?? 1300,
    temperature: raw.temperature ?? 0.75,
    firstByteTimeoutMs: raw.firstByteTimeoutMs ?? 15000,
    cacheSeconds: raw.cacheSeconds ?? 0,
  };
}
