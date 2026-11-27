import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { chat, streamChat } from '../../server/ai/client.ts';
import { config } from '../../server/config.ts';
import { restore } from '../helpers.ts';

beforeEach(() => {
  config.ai.apiKey = 'test-key';
  config.ai.reasoningEffort = '';
});
afterEach(restore);

function reply(text: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { status: 200 });
}

test('a busy answer (429) is retried, honoring a short Retry-After', async () => {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return calls === 1 ? new Response('busy', { status: 429, headers: { 'Retry-After': '0.05' } }) : reply('ok');
  }) as typeof fetch;
  assert.equal(await chat([{ role: 'user', content: 'hi' }]), 'ok');
  assert.equal(calls, 2);
});

test('other errors are not retried', async () => {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response('bad key', { status: 401 });
  }) as typeof fetch;
  await assert.rejects(chat([{ role: 'user', content: 'hi' }]), /HTTP 401: bad key/);
  assert.equal(calls, 1);
});

test('no more than AI_MAX_CONCURRENT calls run at once; the rest wait their turn', async () => {
  config.ai.maxConcurrent = 2;
  let running = 0;
  let mostAtOnce = 0;
  globalThis.fetch = (async () => {
    running++;
    mostAtOnce = Math.max(mostAtOnce, running);
    await new Promise((resolve) => setTimeout(resolve, 20));
    running--;
    return reply('ok');
  }) as typeof fetch;
  const answers = await Promise.all(Array.from({ length: 5 }, () => chat([{ role: 'user', content: 'hi' }])));
  assert.deepEqual(answers, ['ok', 'ok', 'ok', 'ok', 'ok']);
  assert.equal(mostAtOnce, 2);
});

test('a call waiting in the queue can be cancelled', async () => {
  config.ai.maxConcurrent = 1;
  let finishFirst!: () => void;
  globalThis.fetch = (async () => {
    await new Promise<void>((resolve) => (finishFirst = resolve));
    return reply('first');
  }) as typeof fetch;
  const first = chat([{ role: 'user', content: '1' }]);
  const cancel = new AbortController();
  const second = chat([{ role: 'user', content: '2' }], { signal: cancel.signal });
  cancel.abort();
  await assert.rejects(second, { name: 'AbortError' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  finishFirst();
  assert.equal(await first, 'first');
});

test('the stream yields text pieces, why it stopped, and the token count', async () => {
  const events = [
    { choices: [{ delta: { content: '<sec' } }] },
    { choices: [{ delta: { content: 'tion>' } }] },
    { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { completion_tokens: 2 } },
  ];
  const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n';
  globalThis.fetch = (async () => new Response(body, { status: 200 })) as typeof fetch;
  const seen = [];
  for await (const event of streamChat([{ role: 'user', content: 'hi' }])) seen.push(event);
  assert.equal(seen.map((e) => e.text ?? '').join(''), '<section>');
  assert.equal(seen.at(-1)?.finishReason, 'stop');
  assert.equal(seen.at(-1)?.usage?.completion_tokens, 2);
});

test('reasoning_effort is only sent when AI_REASONING_EFFORT is set', async () => {
  const bodies: any[] = [];
  globalThis.fetch = (async (_url: string, init: any) => {
    bodies.push(JSON.parse(init.body));
    return reply('ok');
  }) as typeof fetch;
  await chat([{ role: 'user', content: 'hi' }], { reasoningEffort: 'low' });
  config.ai.reasoningEffort = 'none';
  await chat([{ role: 'user', content: 'hi' }]);
  await chat([{ role: 'user', content: 'hi' }], { reasoningEffort: 'low' });
  assert.deepEqual(bodies.map((b) => b.reasoning_effort), [undefined, 'none', 'low']);
});
