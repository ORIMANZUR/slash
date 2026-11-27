import { join, relative } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { aiMode, config } from './config.ts';
import { configRoutes } from './routes/config.ts';
import { identifyRoutes } from './routes/identify.ts';
import { imageRoutes } from './routes/images.ts';
import { writeRoutes } from './routes/write.ts';
import { corsOrigin, protect } from './security.ts';

/**
 * The Slash server: a small API that slash.js calls, plus three folders of files.
 *
 *   /slash.js   the script your pages include       (client/slash.js)
 *   /kit/…      the built-in design kit             (kit/)
 *   /example/…  an example site to try Slash on     (example/)
 *   /api/…      see the files in routes/
 */
const ROOT = join(import.meta.dirname, '..');

export function createApp(): Hono {
  const app = new Hono();

  app.use('/api/*', cors({ origin: (origin) => corsOrigin(origin) }));
  app.use('/api/*', protect);
  app.use('/api/*', bodyLimit({ maxSize: 256 * 1024 }));

  app.get('/health', (c) => c.json({ ok: true, ai: aiMode() === 'live' ? config.ai.model : aiMode() }));
  configRoutes(app);
  identifyRoutes(app);
  writeRoutes(app);
  imageRoutes(app);

  app.get('/slash.js', serveStatic({ path: fromRoot('client/slash.js') }));
  app.use('/kit/*', serveStatic({ root: fromRoot('.') }));
  app.get('/example', (c) => c.redirect('/example/', 301));
  app.use('/example/*', serveStatic({ root: fromRoot('.') }));
  app.get('/', (c) => c.redirect('/example/'));
  return app;
}

/** serveStatic wants paths relative to where the server was started. */
function fromRoot(path: string): string {
  return relative(process.cwd(), join(ROOT, path)) || '.';
}
