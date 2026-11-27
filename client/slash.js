/*!
 * slash.js: websites that rewrite themselves for every visitor.
 * https://github.com/orimanzur12/slash · MIT license
 *
 * Add one script tag:
 *
 *   <script src="https://YOUR-SLASH-SERVER/slash.js" data-site="mysite" defer></script>
 *
 * and give any section of your page a goal:
 *
 *   <section data-slash="pricing" data-slash-goal="Help them pick the right plan">
 *     …your normal section, shown until the visitor's version is ready, and kept if anything fails…
 *   </section>
 *
 * Facts the AI may use, for the whole page (or per section with data-slash-truth="#some-id"):
 *
 *   <script type="application/json" data-slash-page-truth>{ "plans": […], "features": […] }</script>
 *
 * What happens on every page view, in the order this file is written:
 *   1. Read the page: every element with data-slash and data-slash-goal is a section.
 *   2. Find out who is visiting: a returning visitor, the server's IP lookup (if the site turned
 *      it on), Google One Tap, and as a last resort a small welcome card that asks for a name.
 *   3. Wait for the profile search, if the site wants the full picture before writing.
 *   4. Write every section for this visitor, all at the same time. Each one streams from the
 *      server, is built out of sight in its own Shadow DOM, checked, and swapped in.
 *   5. Anything that fails leaves your original section on the page.
 */
(() => {
  'use strict';

  // ── Settings from the script tag ─────────────────────────────────────────────

  const script = document.currentScript;
  const SITE = (script && script.dataset.site) || 'default';
  /** The Slash server: where this script was loaded from, unless data-server says otherwise. */
  const SERVER = ((script && script.dataset.server) || new URL((script && script.src) || location.href).origin).replace(/\/$/, '');

  /** Everything slash.js knows. `window.Slash.state` shows a copy. */
  const state = {
    config: null, // the site's public settings, from GET /api/config
    visitor: null, // who is visiting
    visit: null, // what the browser knows about this visit
    trace: [], // how the visitor was found, step by step
    lookup: null, // the server's profile search: { status: 'running' | 'done', trace }
    sections: new Map(), // id → { id, original, live, state, stats, error, stop }
    showingOriginal: false,
    welcomeCard: null,
  };

  // ── Small helpers ────────────────────────────────────────────────────────────

  /** localStorage, per site, that never throws (storage can be blocked). */
  const saved = {
    key: (name) => `slash:${SITE}:${name}`,
    get(name) {
      try { return JSON.parse(localStorage.getItem(this.key(name))); } catch { return null; }
    },
    set(name, value) {
      try { localStorage.setItem(this.key(name), JSON.stringify(value)); } catch { /* storage blocked */ }
    },
    remove(name) {
      try { localStorage.removeItem(this.key(name)); } catch { /* storage blocked */ }
    },
  };

  /** Tell the page what's happening: document.addEventListener('slash:identity', e => …). */
  function announce(type, detail) {
    document.dispatchEvent(new CustomEvent(`slash:${type}`, { detail }));
  }

  /** POST JSON to the Slash server. Throws with the server's message on an error status. */
  async function postToServer(path, body, options = {}) {
    const response = await fetch(`${SERVER}/api${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      ...options,
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(json.error || `HTTP ${response.status}`), { status: response.status });
    return json;
  }

  const millisecondsSince = (start) => Math.round(performance.now() - start);
  const escapeHtml = (text) => String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const quietly = (fn) => { try { return fn(); } catch { return undefined; } };
  const prefersLessMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** A random id for this browser, kept so a returning visitor is recognized. It identifies nobody by itself. */
  const visitorId = (() => {
    let id = saved.get('visitor-id');
    if (!id) {
      id = (crypto.randomUUID && crypto.randomUUID()) || Math.random().toString(36).slice(2) + Date.now().toString(36);
      saved.set('visitor-id', id);
    }
    return id;
  })();

  /** What the browser can tell about this visit, with no identity needed. */
  function describeVisit() {
    const query = new URLSearchParams(location.search);
    const utm = {};
    for (const name of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) if (query.get(name)) utm[name] = query.get(name);
    return {
      url: location.href.split('#')[0],
      referrer: document.referrer || undefined,
      utm,
      device: matchMedia('(max-width: 768px)').matches ? 'mobile' : 'desktop',
      viewportWidth: Math.round(innerWidth),
      language: navigator.language,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      localTime: new Date().toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' }),
    };
  }

  // ── 1. Read the page ─────────────────────────────────────────────────────────

  /** Every element with data-slash="id" is a section. Its goal is in data-slash-goal. */
  function findSections() {
    for (const element of document.querySelectorAll('[data-slash]')) {
      const id = element.dataset.slash;
      if (id && !state.sections.has(id)) state.sections.set(id, { id, original: element, live: null, state: 'original', stats: null, error: null, stop: null });
    }
  }

  /** The page as the AI sees it: its facts, and every section's goal (so each one knows its part). */
  async function describePage() {
    const siteImages = new Map((state.config.images || []).map((url) => [new URL(url, location.href).href, url]));
    return {
      url: location.href.split('#')[0],
      title: document.title,
      truth: await pageTruth(),
      sections: [...state.sections.values()]
        .map((section) => ({
          id: section.id,
          goal: section.original.dataset.slashGoal,
          images: [...section.original.querySelectorAll('img')].map((img) => siteImages.get(img.src)).filter(Boolean),
        }))
        .filter((section) => section.goal),
    };
  }

  let pageTruthRead = null;
  function pageTruth() {
    pageTruthRead ||= Promise.resolve(readJsonOrText(document.querySelector('script[data-slash-page-truth]')));
    return pageTruthRead;
  }

  /** A section's own facts: data-slash-truth="#element-id" (a JSON or text block) or a URL. */
  async function sectionTruth(reference) {
    if (!reference) return undefined;
    if (reference.startsWith('#')) return readJsonOrText(document.querySelector(reference));
    const text = await (await fetch(reference)).text();
    return parseJsonOrText(text);
  }

  function readJsonOrText(element) {
    return element ? parseJsonOrText(element.textContent) : undefined;
  }

  function parseJsonOrText(text) {
    try { return JSON.parse(text); } catch { return text.trim(); }
  }

  // ── 2. Find out who is visiting ──────────────────────────────────────────────
  //
  //   a returning visitor     no click   (saved in this browser)
  //   the IP lookup           no click   (server side, only if the site turned it on)
  //   Google One Tap          one tap    (no tap for returning visitors)
  //   the welcome card        a name     (only if nothing else worked)

  async function identify() {
    const visit = describeVisit();
    const request = { site: SITE, visitorId, context: visit };

    const returning = saved.get('visitor');
    if (returning && returning.profile) return remember(returning.profile, [{ step: 'returning visitor', status: 'matched', ms: 0 }], visit);

    // Load Google's script now, so One Tap can appear the moment the server has answered.
    if (state.config.googleClientId) setUpGoogle(request).catch(() => {});

    const trace = (state.trace = []); // filled in step by step, so Slash.state.trace shows the progress
    try {
      const answer = await postToServer('/identify', request);
      trace.push(...(answer.trace || []));
      if (answer.profile) return remember(answer.profile, trace, visit, answer.lookup);
    } catch (error) {
      trace.push({ step: 'server', status: 'error', note: error.message });
    }
    announce('trace', trace);

    if (state.config.googleClientId) {
      const google = await askGoogle(request, trace);
      if (google && google.profile) return remember(google.profile, trace.concat(google.trace || []), visit, google.lookup);
    } else {
      trace.push({ step: 'google one tap', status: 'skipped', ms: 0, note: 'no GOOGLE_CLIENT_ID on the server' });
    }

    const card = await askWithWelcomeCard(request, trace);
    if (card && card.profile) return remember(card.profile, trace.concat(card.trace || []), visit, card.lookup);

    if (state.visitor) return state.visitor; // they signed in with Google while the card was open
    return remember(null, trace, visit);
  }

  function remember(profile, trace, visit, lookup) {
    state.visitor = profile;
    state.trace = trace;
    state.visit = visit;
    state.lookup = lookup || null;
    if (profile) saved.set('visitor', { profile, savedAt: Date.now() });
    announce('identity', { visitor: profile, trace: fullTrace() });
    return profile;
  }

  /** How the visitor was found, then what the profile search did so far. */
  function fullTrace() {
    return state.trace.concat(state.lookup ? state.lookup.trace || [] : []);
  }

  // ── Google One Tap ───────────────────────────────────────────────────────────
  //
  // Google's own prompt: top right on desktop, a bottom sheet on phones. A visitor who already
  // agreed on this site is signed in with no tap at all. The token Google gives us is checked by
  // the server, which reads the name, email and photo from it.

  let googleReady = null;
  let whenGoogleAnswers = null;

  function setUpGoogle(request) {
    googleReady ||= loadGoogleScript().then(() => {
      google.accounts.id.initialize({
        client_id: state.config.googleClientId,
        auto_select: true, // no tap for visitors who already agreed on this site
        cancel_on_tap_outside: false, // a stray click on the page shouldn't close it (closing starts Google's cooldown)
        itp_support: true, // Safari, iOS and Firefox get Google's version of the prompt for them
        context: 'use',
        callback: async ({ credential, select_by }) => {
          let answer;
          try {
            answer = await postToServer('/identify/google', { ...request, credential });
            answer.how = /auto/.test(select_by || '') ? 'signed in automatically' : 'one tap';
          } catch (error) {
            answer = { error: error.message };
          }
          if (whenGoogleAnswers) whenGoogleAnswers(answer);
          else if (answer.profile) signedInLater(answer);
        },
      });
    });
    return googleReady;
  }

  function loadGoogleScript() {
    if (window.google && window.google.accounts) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const tag = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true });
      tag.onload = () => resolve();
      tag.onerror = () => reject(new Error("Google's sign-in script didn't load"));
      document.head.appendChild(tag);
    });
  }

  /** Show Google's prompt. Resolves with the server's answer, or null if it couldn't show or was closed. */
  function askGoogle(request, trace) {
    const startedAt = performance.now();
    // Google sometimes never answers (a blocked script, a browser that keeps its prompt pending).
    // After this long the welcome card shows too, so nobody is left waiting. Google's prompt stays
    // up, and a sign-in that comes later still counts (see signedInLater). 0: wait however long it takes.
    const giveUpAfter = state.config.identify.oneTapWaitMs ?? 8000;
    const browserHandlesIt = 'IdentityCredential' in window; // Chrome and Edge show it themselves (FedCM)

    return new Promise((resolve) => {
      let finished = false;
      const finish = (status, answer, note) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        whenGoogleAnswers = null;
        trace.push({ step: 'google one tap', status, ms: millisecondsSince(startedAt), note });
        announce('trace', trace);
        resolve(answer || null);
      };
      whenGoogleAnswers = (answer) => (answer.profile ? finish('matched', answer, answer.how) : finish('error', null, answer.error));
      const timer = giveUpAfter > 0 && setTimeout(() => finish('timeout', null, `no answer in ${giveUpAfter / 1000}s, so the welcome card shows too`), giveUpAfter);

      setUpGoogle(request)
        .then(() =>
          google.accounts.id.prompt((moment) => {
            if (!browserHandlesIt && quietly(() => moment.isNotDisplayed())) finish('unavailable', null, quietly(() => moment.getNotDisplayedReason()));
            else if (quietly(() => moment.isSkippedMoment())) finish('skipped', null, 'no Google session, closed, or Google is waiting a while before asking again');
            else if (quietly(() => moment.isDismissedMoment()) && quietly(() => moment.getDismissedReason()) !== 'credential_returned')
              finish('dismissed', null, quietly(() => moment.getDismissedReason()));
          }),
        )
        .catch((error) => finish('unavailable', null, error.message));
    });
  }

  /** They signed in with Google after we stopped waiting (the welcome card is up, or was skipped): use it now. */
  function signedInLater(answer) {
    if (state.visitor || !answer || !answer.profile) return;
    if (state.welcomeCard) state.welcomeCard.close();
    remember(answer.profile, state.trace.concat(answer.trace || []), state.visit || describeVisit(), answer.lookup);
    writeEverything();
  }

  // ── The welcome card ─────────────────────────────────────────────────────────
  //
  // The last resort: a small card in a corner (a bottom sheet on phones) that asks for a name and,
  // if the site lists them, a business type. The page stays usable behind it. "Not now" hides it
  // for a week (welcomeCard.snoozeDays).

  function askWithWelcomeCard(request, trace) {
    const settings = state.config.identify.welcomeCard;
    if (settings === false) return Promise.resolve(null);
    const snoozedUntil = saved.get('welcome-card-snoozed-until');
    if (snoozedUntil && Date.now() < snoozedUntil) {
      trace.push({ step: 'welcome card', status: 'skipped', ms: 0, note: `"Not now" until ${new Date(snoozedUntil).toLocaleDateString()}` });
      return Promise.resolve(null);
    }

    const startedAt = performance.now();
    return new Promise((resolve) => {
      const card = buildWelcomeCard(settings || {});
      let open = true;
      const close = (status, answer, note) => {
        if (!open) return;
        open = false;
        state.welcomeCard = null;
        card.host.remove();
        trace.push({ step: 'welcome card', status, ms: millisecondsSince(startedAt), note });
        announce('trace', trace);
        announce('welcome-card', { action: status === 'matched' ? 'sent' : status });
        resolve(answer || null);
      };
      state.welcomeCard = { close: () => close('skipped', null, 'signed in with Google meanwhile') };
      announce('welcome-card', { action: 'shown' });

      card.onNotNow(() => {
        const days = (settings && settings.snoozeDays) ?? 7;
        saved.set('welcome-card-snoozed-until', Date.now() + days * 864e5);
        close('dismissed', null, `"Not now" (asks again in ${days} days)`);
      });
      card.onSend(async ({ fullName, businessType }) => {
        const answer = await postToServer('/identify/name', { ...request, fullName, businessType });
        close('matched', { profile: answer.profile, lookup: answer.lookup }, businessType ? `name and "${businessType}"` : 'name only');
      });
    });
  }

  function buildWelcomeCard(settings) {
    const theme = state.config.theme || {};
    const businessTypes = Array.isArray(settings.businessTypes) ? settings.businessTypes : [];
    const position = ['bottom-left', 'bottom-right', 'bottom-center'].includes(settings.position) ? settings.position : 'bottom-left';

    const host = document.createElement('div');
    host.setAttribute('data-slash-welcome-card', '');
    host.style.setProperty('--card-accent', theme.accent || '#5B4BFF');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${WELCOME_CARD_CSS}</style>
      <form class="card ${position}" role="dialog" aria-labelledby="card-title" aria-describedby="card-subtitle" novalidate>
        <div class="head">
          <div class="wave" aria-hidden="true">${escapeHtml(settings.emoji || '👋')}</div>
          <div><h2 id="card-title">${escapeHtml(settings.title || "Hi! What's your name?")}</h2><p id="card-subtitle">${escapeHtml(settings.subtitle || "We'll shape this page around you. It takes 5 seconds.")}</p></div>
          <button type="button" class="close" aria-label="${escapeHtml(settings.skip || 'Not now')}">×</button>
        </div>
        <label class="hidden-label" for="card-name">Full name</label>
        <input id="card-name" name="fullName" autocomplete="name" autocapitalize="words" enterkeyhint="go" maxlength="80" placeholder="${escapeHtml(settings.namePlaceholder || 'Your full name')}" required>
        ${businessTypes.length ? businessTypeChoices(settings, businessTypes) : ''}
        <div class="error" role="alert"></div>
        <div class="row"><button type="submit" class="send" disabled>${escapeHtml(settings.submit || 'Personalize my page')}</button><button type="button" class="not-now">${escapeHtml(settings.skip || 'Not now')}</button></div>
      </form>`;
    document.body.appendChild(host);

    const form = root.querySelector('form');
    const name = form.elements.fullName;
    const other = form.elements.otherType;
    const send = root.querySelector('.send');
    const error = root.querySelector('.error');
    let businessType = '';

    name.addEventListener('input', () => (send.disabled = name.value.trim().length < 2));
    for (const choice of root.querySelectorAll('.choice')) {
      choice.addEventListener('click', () => {
        const selecting = choice.getAttribute('aria-pressed') !== 'true';
        for (const each of root.querySelectorAll('.choice')) each.setAttribute('aria-pressed', 'false');
        choice.setAttribute('aria-pressed', String(selecting));
        businessType = selecting ? choice.dataset.type : '';
        if (other) {
          other.hidden = !(selecting && choice.hasAttribute('data-other'));
          if (!other.hidden) other.focus();
        }
      });
    }

    return {
      host,
      onNotNow(handler) {
        root.querySelector('.not-now').addEventListener('click', handler);
        root.querySelector('.close').addEventListener('click', handler);
        host.addEventListener('keydown', (event) => event.key === 'Escape' && handler());
      },
      onSend(handler) {
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const fullName = name.value.trim();
          if (fullName.length < 2) return name.focus();
          send.disabled = true;
          error.textContent = '';
          try {
            await handler({ fullName, businessType: other && !other.hidden ? other.value.trim() : businessType });
          } catch (problem) {
            error.textContent = problem.message;
            send.disabled = false;
          }
        });
      },
    };
  }

  function businessTypeChoices(settings, businessTypes) {
    return `<div class="label" id="card-business">${escapeHtml(settings.businessLabel || "What's your business?")} <span>(optional)</span></div>
      <div class="choices" role="group" aria-labelledby="card-business">
        ${businessTypes.map((type) => `<button type="button" class="choice" aria-pressed="false" data-type="${escapeHtml(type)}">${escapeHtml(type)}</button>`).join('')}
        <button type="button" class="choice" aria-pressed="false" data-type="" data-other>${escapeHtml(settings.otherLabel || 'Something else')}</button>
      </div>
      <input class="other" name="otherType" maxlength="80" placeholder="${escapeHtml(settings.otherPlaceholder || 'e.g. yoga studio, law firm')}" aria-label="${escapeHtml(settings.otherLabel || 'Something else')}" hidden>`;
  }

  const WELCOME_CARD_CSS = `
    :host { all: initial }
    .card { position: fixed; z-index: 2147483000; bottom: 20px; width: min(392px, calc(100vw - 40px)); box-sizing: border-box; background: #fff; color: #14142b;
      font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; border-radius: 20px; padding: 20px;
      box-shadow: 0 18px 50px rgba(20, 20, 43, .22), 0 0 0 1px rgba(20, 20, 43, .06); animation: rise .4s cubic-bezier(.2, .8, .2, 1) }
    .bottom-left { left: 20px } .bottom-right { right: 20px } .bottom-center { left: 50%; transform: translateX(-50%) }
    @keyframes rise { from { opacity: 0; translate: 0 16px } to { opacity: 1; translate: 0 0 } }
    @media (prefers-reduced-motion: reduce) { .card { animation: none } }
    .head { display: flex; gap: 12px; align-items: flex-start; margin-bottom: 14px }
    .wave { flex: none; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; font-size: 22px; background: #f1efff }
    h2 { margin: 2px 0; font-size: 18px; line-height: 1.25; letter-spacing: -.01em }
    p { margin: 0; color: #5c5f7a; font-size: 14px; line-height: 1.4 }
    .close { margin-left: auto; flex: none; width: 30px; height: 30px; border: 0; border-radius: 50%; background: transparent; color: #8a8ca8; font-size: 20px; line-height: 1; cursor: pointer }
    .close:hover { background: #f3f3f8 }
    .hidden-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0) }
    input { display: block; box-sizing: border-box; width: 100%; padding: 12px 14px; font: inherit; font-size: 16px; color: inherit; border: 1.5px solid #dcdce8; border-radius: 12px; outline: none; background: #fff }
    input:focus { border-color: var(--card-accent); box-shadow: 0 0 0 3px color-mix(in oklab, var(--card-accent) 18%, transparent) }
    .label { margin: 14px 0 8px; font-size: 13px; font-weight: 600 } .label span { color: #8a8ca8; font-weight: 500 }
    .choices { display: flex; flex-wrap: wrap; gap: 6px }
    .choice { font: inherit; font-size: 13px; font-weight: 600; padding: 7px 11px; border-radius: 999px; border: 1.5px solid #e2e2ec; background: #fff; color: inherit; cursor: pointer }
    .choice[aria-pressed="true"] { background: var(--card-accent); border-color: var(--card-accent); color: #fff }
    .other { margin-top: 8px } .other[hidden] { display: none }
    .row { display: flex; align-items: center; gap: 10px; margin-top: 16px }
    .send { flex: 1; font: inherit; font-weight: 700; font-size: 15px; border: 0; border-radius: 999px; padding: 12px 18px; cursor: pointer; background: var(--card-accent); color: #fff }
    .send:disabled { opacity: .45; cursor: default }
    .not-now { font: inherit; font-size: 14px; font-weight: 600; border: 0; background: transparent; color: #5c5f7a; cursor: pointer; padding: 10px 6px }
    .error { color: #c62828; font-size: 13px; margin-top: 8px } .error:empty { display: none }
    @media (max-width: 600px) {
      .card { left: 0; right: 0; bottom: 0; width: 100%; transform: none; border-radius: 20px 20px 0 0; padding: 16px 16px calc(14px + env(safe-area-inset-bottom)) }
      .choices { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; margin: 0 -16px; padding: 0 16px } .choice { flex: none }
    }`;

  // ── 3. Wait for the profile search ───────────────────────────────────────────
  //
  // Once the server knows a name or an email, it looks for more (work, company, public profiles).
  // By default every section is written once, with the full picture: the page shows your original
  // sections (marked as "waiting") until the search is done or identify.maxWaitMs has passed.

  const lookupRunning = () => Boolean(state.lookup && state.lookup.status === 'running');

  async function refreshVisitor() {
    try {
      const response = await fetch(`${SERVER}/api/profile?site=${encodeURIComponent(SITE)}&visitorId=${encodeURIComponent(visitorId)}`);
      if (!response.ok) return;
      const answer = await response.json();
      state.lookup = answer.lookup;
      state.visitor = answer.profile;
      saved.set('visitor', { profile: answer.profile, savedAt: Date.now() });
      announce('identity', { visitor: state.visitor, trace: fullTrace() });
    } catch {
      // The next check tries again.
    }
  }

  async function waitForLookup(maxMs, checkEveryMs) {
    const startedAt = Date.now();
    while (lookupRunning() && Date.now() - startedAt < maxMs) {
      await new Promise((resolve) => setTimeout(resolve, checkEveryMs));
      await refreshVisitor();
    }
  }

  // ── 4. Write every section ───────────────────────────────────────────────────

  async function writeEverything(options = {}) {
    const settings = state.config.identify;
    if (lookupRunning() && settings.writeAfter !== 'fast') {
      announce('lookup', { status: 'running' });
      for (const section of state.sections.values()) setSectionState(section, 'waiting');
      await waitForLookup(settings.maxWaitMs || 12000, 1000);
      if (!lookupRunning()) announce('lookup', { status: 'done' });
    }
    const writing = writeAllSections(options);
    if (lookupRunning()) rewriteBelowTheScreenWhenLookupFinishes(writing);
    return writing;
  }

  async function writeAllSections(options = {}) {
    if (!state.visitor) return;
    findSections();
    const page = await describePage();
    await Promise.all([...state.sections.values()].map((section) => writeSection(section, page, options)));
    announce('done', { sections: sectionSummaries() });
  }

  /**
   * Some results arrive after the sections were written. When they change the profile, the
   * sections below the visitor's screen are written again, so nothing changes in front of them.
   */
  async function rewriteBelowTheScreenWhenLookupFinishes(writing) {
    announce('lookup', { status: 'running' });
    const before = profileFingerprint(state.visitor);
    await waitForLookup(90000, 2500);
    announce('lookup', { status: state.lookup ? state.lookup.status : 'done' });
    if (profileFingerprint(state.visitor) === before) return;

    await writing;
    const below = [...state.sections.values()].filter((s) => (s.state === 'done' || s.state === 'error') && isBelowTheScreen(s));
    if (!below.length) return;
    const page = await describePage();
    await Promise.all(below.map((section) => writeSection(section, page, { fresh: true })));
    announce('rewritten', { sections: below.map((s) => s.id) });
  }

  function profileFingerprint(profile) {
    if (!profile) return '';
    const { sources, confidence, ...rest } = profile;
    return JSON.stringify(rest);
  }

  function isBelowTheScreen(section) {
    const onScreen = section.live && section.live.isConnected ? section.live : section.original;
    return onScreen.getBoundingClientRect().top > innerHeight;
  }

  function setSectionState(section, newState) {
    section.state = newState;
    section.original.dataset.slashState = newState;
    if (section.live) section.live.dataset.slashState = newState;
    announce('section', { id: section.id, state: newState, stats: section.stats, error: section.error });
  }

  /**
   * Write one section for the visitor. It's built out of sight and, once complete and checked,
   * takes the place of what's on screen (your original, or an earlier version). Any failure
   * leaves what's on screen as it is.
   */
  async function writeSection(section, page, options) {
    const goal = section.original.dataset.slashGoal;
    if (!goal) return;
    if (section.stop) section.stop.abort(); // a newer version replaces one still being written
    const stop = new AbortController();
    section.stop = stop;
    section.error = null;
    section.stats = { firstPieceMs: null, totalMs: null, characters: 0 };
    setSectionState(section, 'writing');
    const startedAt = performance.now();
    const firstPieceTimer = setTimeout(() => stop.abort(), state.config.writing.firstByteTimeoutMs || 15000);

    try {
      await kitLoaded;
      const request = { id: section.id, goal, truth: await sectionTruth(section.original.dataset.slashTruth) };
      const html = await streamSectionHtml(request, page, options, stop.signal, () => {
        clearTimeout(firstPieceTimer);
        section.stats.firstPieceMs = millisecondsSince(startedAt);
        setSectionState(section, 'streaming');
      });
      if (section.stop !== stop) return; // a newer version took over
      section.stats.characters = html.length;

      const live = buildLiveSection(section, html, page);
      swapIn(section, live);
      section.stats.totalMs = millisecondsSince(startedAt);
      setSectionState(section, 'done');
      fillInPhotos(live.shadowRoot);
    } catch (error) {
      if (section.stop !== stop) return;
      section.error = error.name === 'AbortError' ? 'nothing arrived in time' : String(error.message || error);
      section.stats.totalMs = millisecondsSince(startedAt);
      setSectionState(section, section.live ? 'done' : 'error'); // an earlier version stays; otherwise your original does
      console.warn(`[Slash] "${section.id}" kept as it was:`, section.error);
    } finally {
      clearTimeout(firstPieceTimer);
    }
  }

  /** POST /api/write and read the streamed HTML. Calls onFirstPiece when writing has visibly started. */
  async function streamSectionHtml(request, page, options, signal, onFirstPiece) {
    const response = await fetch(`${SERVER}/api/write`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ site: SITE, visitorId, visitor: state.visitor, visit: state.visit, page, section: request, fresh: Boolean(options.fresh) }),
    });
    if (!response.ok || !response.body) throw new Error(`the server answered HTTP ${response.status}`);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const piece = decoder.decode(value, { stream: true });
      if (!piece) continue;
      if (!html) onFirstPiece();
      html += piece;
    }
    html += decoder.decode();
    if (!hasRealContent(html)) throw new Error('the AI wrote no usable section');
    return html;
  }

  function hasRealContent(html) {
    return html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, '').trim().length > 10;
  }

  /** The section's own Shadow DOM: the kit's styles, the theme, and the checked HTML. */
  function buildLiveSection(section, html, page) {
    const host = document.createElement('div');
    host.setAttribute('data-slash-section', section.id);
    applyTheme(host);
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.adoptedStyleSheets = [baseStyles(), ...kitStyleSheets];
    shadow.append(safeHtml(html));
    if (kitStyleSheets.length) {
      keepOneSection(shadow);
      keepAllowedImages(shadow, section.id, page);
      limitCss(shadow);
    }
    return host;
  }

  /** Put the finished section on screen where your original (or an earlier version) is. */
  function swapIn(section, live) {
    const onScreen = section.live && section.live.isConnected ? section.live : section.original;
    if (section.original.id) live.id = section.original.id; // keep #links to it working
    section.live = live;
    if (onScreen.isConnected) keepPageRhythm(live, onScreen);
    if (state.showingOriginal || !onScreen.isConnected) return; // ready for when "show live" is chosen
    onScreen.replaceWith(live);
    if (!prefersLessMotion())
      live.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }

  function sectionSummaries() {
    return [...state.sections.values()].map((s) => ({ id: s.id, state: s.state, stats: s.stats, error: s.error }));
  }

  // ── The design kit and the theme ─────────────────────────────────────────────

  let kitStyleSheets = [];
  let kitLoaded = Promise.resolve();

  /**
   * The kit's stylesheets go into every section's Shadow DOM. They're also linked on the page
   * once, which is what loads the kit's fonts (fonts declared inside a Shadow DOM don't load).
   */
  function loadKit() {
    const urls = (state.config.kit && state.config.kit.stylesheets) || [];
    for (const url of urls) linkOnPage(new URL(url, SERVER + '/').href);
    kitLoaded = Promise.all(urls.map(fetchStyleSheet)).then((sheets) => {
      kitStyleSheets = sheets.filter(Boolean);
    });
  }

  async function fetchStyleSheet(url) {
    try {
      const response = await fetch(new URL(url, SERVER + '/'));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(await response.text());
      return sheet;
    } catch (error) {
      console.warn(`[Slash] kit stylesheet ${url} didn't load:`, error.message || error);
      return null;
    }
  }

  function linkOnPage(href) {
    if ([...document.querySelectorAll('link[rel="stylesheet"]')].some((link) => link.href === href)) return;
    document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'stylesheet', href }));
  }

  /** The site's theme (site.json → theme) on an element, the way the kit reads it. */
  function applyTheme(element) {
    const theme = state.config.theme || {};
    if (theme.accent) element.style.setProperty('--slash-accent', theme.accent);
    for (const name of ['palette', 'voice', 'shape', 'scale']) if (theme[name]) element.setAttribute(`data-slash-${name}`, theme[name]);
  }

  /** Also on the page itself, unless the page set its own (then your original sections match too). */
  function applyThemeToPage() {
    const page = document.documentElement;
    if (!page.hasAttribute('data-slash-palette') && !page.style.getPropertyValue('--slash-accent')) applyTheme(page);
  }

  let base = null;
  function baseStyles() {
    if (base) return base;
    base = new CSSStyleSheet();
    base.replaceSync(`
      :host { display: block; overflow: clip } /* a section may grow as tall as it likes, but never draws over the rest of the page */
      *, *::before, *::after { box-sizing: border-box }
      img { max-width: 100%; height: auto }
      img[data-slash-image] { display: block; object-fit: cover; background: linear-gradient(110deg, rgba(20,20,43,.07) 8%, rgba(20,20,43,.03) 18%, rgba(20,20,43,.07) 33%); background-size: 200% 100%; animation: slash-shimmer 1.4s linear infinite }
      img[data-slash-image]:not([src]) { width: 100%; aspect-ratio: 3 / 2 }
      img[data-slash-image].slash-loaded { animation: slash-fade .6s ease both; background: none }
      @keyframes slash-fade { from { opacity: 0 } to { opacity: 1 } }
      @keyframes slash-shimmer { to { background-position-x: -200% } }`);
    return base;
  }

  // ── Checking what the AI wrote ───────────────────────────────────────────────

  /**
   * Parse the HTML without running anything, and remove what must never reach your page:
   * scripts, frames, embedded objects, event handlers (onclick=…) and javascript: links.
   */
  const NEVER = 'script, iframe, frame, object, embed, link, meta, base, noscript, template';
  function safeHtml(html) {
    const template = document.createElement('template');
    template.innerHTML = html; // a template's content is inert: nothing in it loads or runs
    for (const element of template.content.querySelectorAll(NEVER)) element.remove();
    for (const element of template.content.querySelectorAll('*')) {
      for (const attribute of [...element.attributes]) {
        const name = attribute.name.toLowerCase();
        const unsafeLink = ['href', 'src', 'action', 'formaction', 'xlink:href'].includes(name) && /^\s*(javascript|vbscript|data):/i.test(attribute.value) && !/^\s*data:image\//i.test(attribute.value);
        if (name.startsWith('on') || unsafeLink) element.removeAttribute(attribute.name);
      }
    }
    return template.content;
  }

  /**
   * With a kit, a section is one <section class="slash"> (plus its small <style>). Anything else
   * the AI put beside it goes, and a reply with no real section is refused (your original stays).
   * Two cleanups: one ground per section, and no check marks typed into lists that draw their own.
   */
  const TYPED_MARK = /^[\s✓✔☑✅•·▪]+$/;
  function keepOneSection(shadow) {
    const section = shadow.querySelector('section.slash') || shadow.querySelector('section');
    if (!section || section.textContent.trim().length < 16) throw new Error('the AI wrote no usable section');
    if (section.parentNode !== shadow) shadow.append(section);
    for (const node of [...shadow.childNodes]) if (node !== section && node.nodeName !== 'STYLE') node.remove();

    if (!section.querySelector('.slash-wrap')) {
      const wrap = Object.assign(document.createElement('div'), { className: 'slash-wrap' }); // the kit's content width
      wrap.append(...section.childNodes);
      section.append(wrap);
    }
    const grounds = ['slash--tint', 'slash--dark', 'slash--accent'].filter((ground) => section.classList.contains(ground));
    section.classList.remove(...grounds.slice(1));

    for (const bento of shadow.querySelectorAll('.slash-bento')) closeBentoGaps(bento);
    for (const item of shadow.querySelectorAll('.slash-check > li')) removeTypedCheckMark(item);
  }

  function removeTypedCheckMark(item) {
    let first = item.firstChild;
    while (first && first.nodeType === Node.TEXT_NODE && !first.textContent.trim()) first = first.nextSibling;
    if (!first) return;
    if (first.nodeType === Node.ELEMENT_NODE && (first.matches('i.slash-ic, svg') || TYPED_MARK.test(first.textContent))) first.remove();
    else if (first.nodeType === Node.TEXT_NODE) first.textContent = first.textContent.replace(/^[\s✓✔☑✅•·▪]+/, '');
  }

  /**
   * With a kit, the kit decides how things look. The AI's own CSS is cut down to small layout
   * adjustments (spacing, alignment, max-width, placement in the kit's grids): no fonts, sizes,
   * colors, shadows or column layouts of its own. That's what lets it design freely without the
   * result breaking or drifting from your look.
   */
  const ALLOWED_PROPERTY = /^(--|margin|padding|gap$|row-gap$|column-gap$|align-|justify-|place-|text-align$|order$|grid-column|grid-row|grid-area$|flex|max-width$|max-inline-size$|aspect-ratio$|text-wrap)/;
  const KIT_LAYOUT_CLASS = /(^|\s)slash-(wrap|row|stack|grid|figures|split|aside|bento|cell|steps|timeline|versus|list|check|chips|price|stat|cite|btn)/;
  const BLOCK_TAG = /^(DIV|LI|ARTICLE|SECTION|FIGURE|BLOCKQUOTE|UL|OL|DL)$/;

  function limitCss(shadow) {
    for (const style of shadow.querySelectorAll('style')) {
      try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(style.textContent);
        limitRules(sheet.cssRules, shadow);
        style.textContent = [...sheet.cssRules].map((rule) => rule.cssText).join('\n');
      } catch {
        style.remove();
      }
    }
    for (const element of shadow.querySelectorAll('[style]')) {
      useKitLayout(element, element.style);
      keepAllowedProperties(element.style);
    }
  }

  function limitRules(rules, shadow) {
    for (const rule of rules) {
      if (rule.style) {
        if (rule.selectorText && rule.style.display) {
          try {
            for (const element of shadow.querySelectorAll(rule.selectorText)) useKitLayout(element, rule.style);
          } catch {
            // A selector that can't be looked up (::before and the like).
          }
        }
        keepAllowedProperties(rule.style);
      }
      if (rule.cssRules) limitRules(rule.cssRules, shadow);
    }
  }

  function keepAllowedProperties(style) {
    for (const property of [...style]) if (!ALLOWED_PROPERTY.test(property)) style.removeProperty(property);
  }

  /** The AI built a row or columns with CSS of its own: it gets the kit's version, which holds at every screen width. */
  function useKitLayout(element, style) {
    if (!/^(inline-)?(flex|grid)$/.test(style.display) || KIT_LAYOUT_CLASS.test(element.getAttribute('class') || '')) return;
    const children = [...element.children];
    if (/flex$/.test(style.display) && /^column/.test(style.flexDirection)) element.classList.add('slash-stack');
    else if (children.length > 1 && children.every((child) => BLOCK_TAG.test(child.tagName))) {
      element.classList.add('slash-grid');
      if (!element.style.getPropertyValue('--min')) element.style.setProperty('--min', '200px');
    } else element.classList.add('slash-row');
  }

  /** A bento row that doesn't add up to the grid's 6 columns leaves a hole: its last cell stretches to close it. */
  function closeBentoGaps(bento) {
    const cells = [...bento.children];
    if (cells.some((cell) => cell.classList.contains('slash-cell--tall'))) return; // tall cells take columns in the next row too
    const width = (cell) => (cell.classList.contains('slash-cell--6') ? 6 : cell.classList.contains('slash-cell--4') ? 4 : cell.classList.contains('slash-cell--3') ? 3 : 2);
    let row = [];
    let used = 0;
    const endRow = () => {
      if (row.length && used < 6) {
        const last = row[row.length - 1];
        last.style.setProperty('--span', String(width(last) + 6 - used));
      }
      row = [];
      used = 0;
    };
    for (const cell of cells) {
      if (used + width(cell) > 6) endRow();
      row.push(cell);
      used += width(cell);
      if (used === 6) endRow();
    }
    endRow();
  }

  // ── Images ───────────────────────────────────────────────────────────────────

  /**
   * Which of your images each section may use: each image goes to one section only, first to
   * the section whose original shows it, then the rest, one each, to sections (in page order)
   * that have none. The server offers the AI exactly these (server/write/site-images.ts).
   */
  function assignImages(sections) {
    const images = state.config.images || [];
    const assigned = new Map();
    const used = new Set();
    for (const section of sections) {
      const own = [...new Set(section.images || [])].filter((url) => images.includes(url) && !used.has(url));
      own.forEach((url) => used.add(url));
      assigned.set(section.id, own);
    }
    const unused = images.filter((url) => !used.has(url));
    for (const section of sections) if (!assigned.get(section.id).length && unused.length) assigned.set(section.id, [unused.shift()]);
    return assigned;
  }

  /**
   * Each section shows only the images given to it, each once, and only the page's first section
   * may ask for an AI photo (one). Anything else the AI put in is removed, and a layout that loses
   * its picture closes up.
   */
  function keepAllowedImages(shadow, sectionId, page) {
    const mine = new Set((assignImages(page.sections).get(sectionId) || []).map((url) => new URL(url, location.href).href));
    const photoAllowed = Boolean(state.config.aiImages) && page.sections.length > 0 && page.sections[0].id === sectionId;
    const seen = new Set();
    for (const img of [...shadow.querySelectorAll('img')]) {
      if (img.hasAttribute('data-slash-image')) {
        if (!photoAllowed || seen.has('photo') || !img.dataset.slashImage) removeImage(img);
        seen.add('photo');
        continue;
      }
      const url = quietly(() => new URL(img.getAttribute('src') || '', location.href).href) || '';
      if (!mine.has(url) || seen.has(url)) removeImage(img);
      seen.add(url);
    }
  }

  /** Remove an image and its frame, then close up: an empty cell goes, a two-column layout becomes one. */
  function removeImage(img) {
    let node = img.closest('figure, picture') || img;
    while (node.parentElement && node.parentElement.children.length === 1 && !node.parentElement.matches('section, .slash-wrap')) node = node.parentElement;
    const parent = node.parentElement;
    node.remove();
    if (parent && parent.matches('.slash-split, .slash-aside, .slash-versus') && parent.children.length < 2)
      parent.classList.remove('slash-split', 'slash-split--top', 'slash-split--media', 'slash-split--text', 'slash-aside', 'slash-versus');
    if (parent && parent.matches('.slash-bento')) closeBentoGaps(parent);
  }

  /** The AI photo (<img data-slash-image="what to photograph">) is made after the section is on screen, then fades in. */
  const TRANSPARENT_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  function fillInPhotos(shadow) {
    for (const img of shadow.querySelectorAll('img[data-slash-image]')) {
      const size = photoSize(img);
      img.src = TRANSPARENT_PIXEL;
      requestPhoto(img.dataset.slashImage, size)
        .then((url) => {
          if (!url) return removeImage(img);
          img.addEventListener('load', () => img.classList.add('slash-loaded'), { once: true });
          img.src = url;
        })
        .catch(() => removeImage(img));
    }
  }

  function photoSize(img) {
    const frame = img.closest('.slash-photo');
    if (frame) return frame.classList.contains('slash-photo--tall') ? '1024x1536' : frame.classList.contains('slash-photo--square') ? '1024x1024' : '1536x1024';
    const width = Number(img.getAttribute('width')) || 1536;
    const height = Number(img.getAttribute('height')) || 1024;
    img.style.aspectRatio = `${width} / ${height}`;
    return width > height ? '1536x1024' : width < height ? '1024x1536' : '1024x1024';
  }

  const photoRequests = new Map();
  function requestPhoto(request, size) {
    const key = `${size}|${request}`;
    if (!photoRequests.has(key)) photoRequests.set(key, postToServer('/image', { site: SITE, request, size }).then((answer) => (answer && answer.url ? SERVER + answer.url : null)));
    return photoRequests.get(key);
  }

  // ── Page rhythm ──────────────────────────────────────────────────────────────
  //
  // Sections choose their own ground (light, tint, dark, accent) without seeing each other, and
  // left alone they often choose the same one. Two heavy grounds (dark or the accent color) side
  // by side make the page a wall, and two tinted ones merge into one block. So a section that would
  // land next to the same kind of ground steps down: heavy to tint, tint to light.

  function keepPageRhythm(live, onScreen) {
    const section = live.shadowRoot.querySelector('section');
    if (!section) return;
    const neighbors = [visibleNeighbor(onScreen, 'previousElementSibling'), visibleNeighbor(onScreen, 'nextElementSibling')].map(groundOf);
    if (section.matches('.slash--dark, .slash--accent') && neighbors.includes('dark')) {
      section.classList.remove('slash--dark', 'slash--accent');
      section.classList.add('slash--tint');
    }
    if (section.matches('.slash--tint') && neighbors.includes('tint')) section.classList.remove('slash--tint');
  }

  function visibleNeighbor(element, direction) {
    let next = element[direction];
    while (next && (next.matches('script, style, template, link, [hidden], [data-slash-welcome-card]') || next.getBoundingClientRect().height === 0)) next = next[direction];
    return next;
  }

  /** 'dark', 'tint' (a light ground that differs from the page's) or 'plain'. */
  function groundOf(element) {
    if (!element) return 'plain';
    const surface = element.hasAttribute('data-slash-section') ? element.shadowRoot && element.shadowRoot.querySelector('section') : element;
    if (!surface) return 'plain';
    const [red, green, blue, alpha] = toRgba(getComputedStyle(surface).backgroundColor);
    if (alpha < 128) return 'plain';
    if ((0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255 < 0.35) return 'dark';
    const page = toRgba(getComputedStyle(document.body).backgroundColor);
    const difference = page[3] < 128 ? 255 * 3 - (red + green + blue) : Math.abs(red - page[0]) + Math.abs(green - page[1]) + Math.abs(blue - page[2]);
    return difference > 12 ? 'tint' : 'plain';
  }

  let pixel = null;
  /** Any CSS color (rgb, oklch, color-mix…) as [r, g, b, a], by painting one pixel. */
  function toRgba(color) {
    pixel ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillStyle = 'rgba(0,0,0,0)';
    pixel.fillStyle = color;
    pixel.fillRect(0, 0, 1, 1);
    return pixel.getImageData(0, 0, 1, 1).data;
  }

  // ── window.Slash: for your own code ──────────────────────────────────────────

  function showOriginal(on) {
    state.showingOriginal = Boolean(on);
    for (const section of state.sections.values()) {
      if (!section.live) continue;
      if (on && section.live.isConnected) section.live.replaceWith(section.original);
      if (!on && section.original.isConnected && (section.state === 'done' || section.state === 'streaming')) section.original.replaceWith(section.live);
    }
    announce('view', { original: state.showingOriginal });
  }

  window.Slash = {
    version: '0.1.0',
    /** A snapshot: the site's settings, the visitor, how they were found, and every section's state. */
    get state() {
      return {
        config: state.config,
        visitor: state.visitor,
        trace: fullTrace(),
        lookup: state.lookup ? state.lookup.status : null,
        sections: sectionSummaries(),
        showingOriginal: state.showingOriginal,
        visitorId,
      };
    },
    /** Show your original sections (true) or the visitor's versions (false). */
    showOriginal,
    /** Write every section again for the same visitor: a new take. */
    async rewrite() {
      showOriginal(false);
      return writeAllSections({ fresh: true });
    },
    /** Forget this visitor here and on the server. Google's automatic sign-in stays on. */
    async forgetMe() {
      saved.remove('visitor');
      saved.remove('welcome-card-snoozed-until');
      await postToServer('/forget', { site: SITE, visitorId }).catch(() => {});
    },
    /** Forget this visitor, and stop Google from signing them straight back in. */
    async signOut() {
      await window.Slash.forgetMe();
      if (window.google && google.accounts) quietly(() => google.accounts.id.disableAutoSelect());
    },
  };

  // ── Start ────────────────────────────────────────────────────────────────────

  async function start() {
    findSections();
    try {
      const response = await fetch(`${SERVER}/api/config?site=${encodeURIComponent(SITE)}`);
      state.config = await response.json();
      if (!response.ok) throw new Error(state.config.error || `HTTP ${response.status}`);
    } catch (error) {
      console.warn('[Slash] no settings from the server, so the page stays as it is:', error);
      return;
    }
    applyThemeToPage();
    loadKit();
    announce('ready', state.config);

    const visitor = await identify().catch((error) => {
      console.warn('[Slash] could not find out who is visiting:', error);
      return null;
    });
    if (visitor) await writeEverything();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
