import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Hono } from 'hono';
import { aiImagesOn, IMAGE_FOLDER, makeImage } from '../images/ai-images.ts';
import { log } from '../log.ts';
import { getSite } from '../sites.ts';

/**
 *   POST /api/image          make the photo a section asked for → { url }. 204 when AI images are off.
 *   GET  /api/images/<file>  the saved photo
 */
export function imageRoutes(app: Hono) {
  app.post('/api/image', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const site = getSite(body.site);
    if (!site || typeof body.request !== 'string' || !body.request.trim()) return c.json({ error: 'site and request are required' }, 400);
    if (!aiImagesOn(site)) return c.body(null, 204);
    try {
      const file = await makeImage(site, body.request.slice(0, 2000), String(body.size ?? ''));
      return c.json({ url: `/api/images/${file}` });
    } catch (error: any) {
      log('image', `failed: ${error?.message ?? error}`);
      return c.json({ error: 'the image could not be made' }, 502);
    }
  });

  app.get('/api/images/:file', (c) => {
    const file = c.req.param('file');
    const path = join(IMAGE_FOLDER, file);
    if (!/^[a-f0-9]{40}\.png$/.test(file) || !existsSync(path)) return c.notFound();
    return c.body(readFileSync(path), 200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' });
  });
}
