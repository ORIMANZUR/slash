import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config.ts';
import type { Site } from '../types.ts';

/**
 * AI images (optional, needs OPENAI_API_KEY). The AI may write <img data-slash-image="what to
 * photograph"> in the page's first section; once that section is on screen, the browser asks for
 * the photo and it fades in. Image models take seconds to minutes, so this never holds a section
 * up. Each image is saved on disk under a hash of its request, and reused.
 */
export const IMAGE_FOLDER = join(import.meta.dirname, '..', '..', '.cache', 'images');
const SIZES = new Set(['1024x1024', '1536x1024', '1024x1536']);
const inProgress = new Map<string, Promise<string>>();

export function aiImagesOn(site: Site): boolean {
  return Boolean(config.images.apiKey) && site.aiImages.enabled;
}

/** Make (or reuse) the image; resolves with its file name in IMAGE_FOLDER. */
export function makeImage(site: Site, request: string, size: string): Promise<string> {
  const prompt = site.aiImages.style ? `${request}\n\nStyle: ${site.aiImages.style}` : request;
  const imageSize = SIZES.has(size) ? size : '1536x1024';
  const file = createHash('sha1').update(`${config.images.model}|${imageSize}|${prompt}`).digest('hex') + '.png';

  if (existsSync(join(IMAGE_FOLDER, file))) return Promise.resolve(file);
  if (!inProgress.has(file)) {
    const job = generate(prompt, imageSize, file).finally(() => inProgress.delete(file));
    inProgress.set(file, job);
  }
  return inProgress.get(file)!;
}

async function generate(prompt: string, size: string, file: string): Promise<string> {
  const response = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.images.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: config.images.model, prompt, size, quality: config.images.quality, n: 1 }),
    signal: AbortSignal.timeout(240_000),
  });
  if (!response.ok) throw new Error(`OpenAI images HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const base64 = ((await response.json()) as any).data?.[0]?.b64_json;
  if (!base64) throw new Error('OpenAI images: the answer had no image');
  mkdirSync(IMAGE_FOLDER, { recursive: true });
  writeFileSync(join(IMAGE_FOLDER, file), Buffer.from(base64, 'base64'));
  return file;
}
