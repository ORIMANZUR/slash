import type { Hono } from 'hono';
import { aiMode, config } from '../config.ts';
import { aiImagesOn } from '../images/ai-images.ts';
import { getSite } from '../sites.ts';

/** GET /api/config?site=<id>: the public part of a site's settings, which slash.js reads first. Never any keys. */
export function configRoutes(app: Hono) {
  app.get('/api/config', (c) => {
    const site = getSite(c.req.query('site'));
    if (!site) return c.json({ error: 'unknown site' }, 404);
    return c.json({
      site: { id: site.id, name: site.name },
      theme: site.theme,
      kit: { stylesheets: site.kit?.stylesheets ?? [] },
      images: site.images.map((image) => image.url),
      aiImages: aiImagesOn(site),
      googleClientId: site.identify.googleOneTap ? config.googleClientId || null : null,
      identify: {
        oneTapWaitMs: site.identify.oneTapWaitMs,
        welcomeCard: site.identify.welcomeCard,
        writeAfter: site.identify.lookup.writeAfter,
        maxWaitMs: site.identify.lookup.maxWaitMs,
      },
      writing: { firstByteTimeoutMs: site.writing.firstByteTimeoutMs },
      ai: aiMode() === 'live' ? config.ai.model : 'mock (no AI_API_KEY)',
    });
  });
}
