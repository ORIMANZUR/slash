import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';

/**
 * The whole thing in a real browser: the example page, slash.js and the server, with the
 * built-in mock AI (no key, no cost). Run with `npm run test:e2e`.
 */
const ROOT = join(import.meta.dirname, '..', '..');

let browser: Browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

/** Start a Slash server on a free port with these settings. */
async function startServer(env: Record<string, string>): Promise<{ url: string; stop: () => void }> {
  const port = 4100 + Math.floor(Math.random() * 800);
  const server: ChildProcess = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), AI_API_KEY: '', GOOGLE_CLIENT_ID: '', RATE_LIMIT_PER_MINUTE: '0', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise<void>((resolve, reject) => {
    server.stdout!.on('data', (data) => String(data).includes('Slash is running') && resolve());
    server.on('exit', (code) => reject(new Error(`the server stopped (exit ${code})`)));
    setTimeout(() => reject(new Error('the server did not start')), 15000);
  });
  return { url: `http://localhost:${port}`, stop: () => server.kill() };
}

async function openExample(url: string): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${url}/example/`);
  return { page, errors };
}

function allSectionsSettled(page: Page) {
  return page.waitForFunction(
    () => (window as any).Slash?.state.sections.length > 0 && (window as any).Slash.state.sections.every((s: any) => s.state === 'done' || s.state === 'error'),
    null,
    { timeout: 20000 },
  );
}

async function fillWelcomeCard(page: Page) {
  const card = page.locator('[data-slash-welcome-card]');
  await card.waitFor({ state: 'attached', timeout: 10000 }); // its content lives in a shadow root
  await card.locator('input[name=fullName]').fill('Dana Cohen');
  await card.locator('.choice', { hasText: 'Fitness & wellness' }).click();
  await card.locator('button.send').click();
}

test('a new visitor fills in the welcome card and every section is written for them', async () => {
  const server = await startServer({ AI_MOCK: '1' });
  try {
    const { page, errors } = await openExample(server.url);
    await fillWelcomeCard(page);
    await allSectionsSettled(page);

    const state = await page.evaluate(() => (window as any).Slash.state);
    assert.equal(state.visitor.fullName, 'Dana Cohen');
    assert.equal(state.visitor.foundBy, 'welcome-card');
    assert.deepEqual(state.sections.map((s: any) => s.state), ['done', 'done', 'done', 'done']);

    const live = page.locator('[data-slash-section]');
    assert.equal(await live.count(), 4);
    assert.match((await live.first().locator('h2').textContent()) ?? '', /Dana/);
    assert.equal(await live.first().getAttribute('data-slash-palette'), 'cool');
    assert.equal(await page.locator('[data-slash="hero"]').count(), 0, 'the original is replaced');

    // A returning visitor: no card, written straight away.
    await page.reload();
    await allSectionsSettled(page);
    const trace = await page.evaluate(() => (window as any).Slash.state.trace.map((t: any) => t.step));
    assert.ok(trace.includes('returning visitor'));
    assert.equal(await page.locator('[data-slash-welcome-card]').count(), 0);

    // Show the originals, then the visitor's versions again.
    await page.evaluate(() => (window as any).Slash.showOriginal(true));
    assert.equal(await page.locator('[data-slash-section]').count(), 0);
    assert.equal(await page.locator('[data-slash]').count(), 4);
    await page.evaluate(() => (window as any).Slash.showOriginal(false));
    assert.equal(await page.locator('[data-slash-section]').count(), 4);

    assert.deepEqual(errors, []);
  } finally {
    server.stop();
  }
});

test('when Google never answers, the welcome card shows anyway', async () => {
  const server = await startServer({ AI_MOCK: '1', GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com' });
  try {
    const page = await browser.newPage();
    await page.route('https://accounts.google.com/**', () => {}); // never answered
    await page.route('**/api/config?*', async (route) => {
      const response = await route.fetch();
      const settings = await response.json();
      settings.identify.oneTapWaitMs = 500; // the default is 8 seconds
      await route.fulfill({ response, json: settings });
    });
    await page.goto(`${server.url}/example/`);
    await page.locator('[data-slash-welcome-card]').waitFor({ state: 'attached', timeout: 5000 });
    const trace = await page.evaluate(() => (window as any).Slash.state.trace);
    assert.equal(trace.find((t: any) => t.step === 'google one tap')?.status, 'timeout');
  } finally {
    server.stop();
  }
});

test('when the AI fails, the page keeps its original sections', async () => {
  const server = await startServer({ AI_MOCK: 'error' });
  try {
    const { page, errors } = await openExample(server.url);
    await fillWelcomeCard(page);
    await allSectionsSettled(page);

    const states = await page.evaluate(() => (window as any).Slash.state.sections.map((s: any) => s.state));
    assert.deepEqual(states, ['error', 'error', 'error', 'error']);
    assert.equal(await page.locator('[data-slash-section]').count(), 0);
    assert.equal(await page.locator('[data-slash]').count(), 4);
    assert.ok(await page.locator('[data-slash="hero"] h1').isVisible());
    assert.deepEqual(errors, []);
  } finally {
    server.stop();
  }
});
