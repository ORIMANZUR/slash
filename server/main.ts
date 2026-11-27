import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { aiMode, config } from './config.ts';

/** Starts the Slash server. `npm start` (or `npm run dev` to restart on every change). */
serve({ fetch: createApp().fetch, port: config.port }, (info) => {
  const ai = aiMode() === 'live' ? `${config.ai.model} at ${config.ai.baseUrl}` : 'the built-in mock (set AI_API_KEY for a real model)';
  console.log(`Slash is running on http://localhost:${info.port}`);
  console.log(`  AI:       ${ai}`);
  console.log(`  example:  http://localhost:${info.port}/example/`);
});
