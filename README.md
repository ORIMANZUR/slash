# Slash

**Websites that rewrite themselves for every visitor.**

Add one script tag. Give a section of your page a goal. Slash finds out who is visiting, and an AI writes that section again for this one person, in your design, using only your facts. A personal trainer and the head of marketing at a bank open the same page and each see a page made for them.

```html
<script src="https://your-slash-server/slash.js" data-site="mysite" defer></script>

<section data-slash="pricing" data-slash-goal="Help them pick the right plan">
  …your normal pricing section…
</section>
```

Your own section is never lost. It stays on screen until the visitor's version is ready, and if anything fails it simply stays.

MIT licensed. No accounts and no dashboard: one small Node server and one script.

---

## Contents

- [Try it in one minute](#try-it-in-one-minute)
- [How it works, step by step](#how-it-works-step-by-step)
- [Why sections get goals, not layouts](#why-sections-get-goals-not-layouts)
- [Add Slash to your website](#add-slash-to-your-website)
- [site.json: a site's settings](#sitejson-a-sites-settings)
- [The AI: any OpenAI-compatible API](#the-ai-any-openai-compatible-api)
- [Optional modules](#optional-modules)
- [Privacy](#privacy)
- [slash.js in your own code](#slashjs-in-your-own-code)
- [Deploying](#deploying)
- [How the code is organized](#how-the-code-is-organized)
- [Contributing](#contributing)

---

## Try it in one minute

You need Node 20.12 or later.

```bash
git clone https://github.com/orimanzur12/slash.git
```

```bash
cd slash && npm install
```

```bash
npm start
```

Open http://localhost:3000/example/. Type a name, pick a business type, and the four sections of the example page are written for you.

With no key, a built-in mock AI writes simple placeholder sections, so everything works without any cost. To see real sections, copy `.env.example` to `.env`, set `AI_API_KEY`, and restart. The default model is Qwen on [Cerebras](https://cloud.cerebras.ai), which writes a whole section in about a second.

---

## How it works, step by step

Here is everything that happens from the moment the page loads. Each step names the file that does it, so you can read the code in the same order.

```
 the page                 slash.js (browser)                    the Slash server
 ─────────                ──────────────────                    ────────────────
 sections with goals ──▶  1. read the page
                          2. who is visiting? ───────────────▶  returning visitor? IP lookup?
                             (Google One Tap, welcome card) ──▶  verify, save the profile
                                                                3. profile search (in the background)
                          4. write every section ────────────▶  build the prompt, ask the AI
                             (all at the same time)       ◀────  stream the HTML back, cleaned
                          5. build it out of sight, check it
                          6. swap it in (or keep yours)
```

### 1. Read the page ([client/slash.js](client/slash.js))

Every element with `data-slash` and `data-slash-goal` is a section. Slash reads each section's goal and facts, the page's facts, and which of your images each section shows. It never sends your HTML to the AI. Your section is only what visitors see while they wait, and what stays if anything fails.

### 2. Find out who is visiting ([client/slash.js](client/slash.js), [server/identify/](server/identify))

Slash tries these in order and stops at the first one that works:

1. **A returning visitor.** The browser keeps a random visitor id, and the server remembers who it belongs to.
2. **The IP lookup**, only if your site turns it on. The server asks RB2B, then 1Lookup, whether the visitor's IP belongs to a known person. It is off by default: read [Privacy](#privacy) first.
3. **Google One Tap.** Google's own sign-in prompt. The server verifies the token Google gives the page ([server/identify/google.ts](server/identify/google.ts)).
4. **The welcome card.** A small card asks for a name and, if they like, the kind of business they're in. It's fully configurable, and visitors can skip it.

The result is a **visitor profile** ([server/types.ts](server/types.ts)): a name, and whatever else is known, such as a job title, a company or an industry.

### 3. The profile search ([server/lookup/](server/lookup))

A name alone makes for a thin page. Once Slash knows a name or an email, the server starts a search across optional sources, each one running only when its key is set:

- **fast** sources answer while the visitor signs in: Gravatar, People Data Labs, Apollo, Hunter, and the visitor's rough location from their IP.
- **deep** sources run in the background: the company's own website, and a web search whose results an AI checks ("is this really the same person?") before anything is kept.
- **last**: social profiles, built on what the others found.

Every source returns a small patch of fields. [clean.ts](server/lookup/clean.ts) scrubs it, keeping work facts and public profiles only. [merge.ts](server/lookup/merge.ts) adds it to the profile. When two sources disagree, the more trusted one wins, and what the visitor said themselves beats every source.

The site chooses whether to write right away or to wait for the full picture (`lookup.writeAfter`). When results arrive late and change the profile, the sections below the visitor's screen are written again, so nothing changes in front of their eyes.

### 4. Write every section ([server/write/](server/write))

slash.js asks the server for all the sections at the same time (`POST /api/write`, one request per section). For each one, [prompt.ts](server/write/prompt.ts) builds the request to the AI from:

- the **standing instructions** ([instructions.ts](server/write/instructions.ts)): the craft, the rules, and what is already decided,
- the **design kit guide**: every class the AI may use,
- the **site rules** from site.json,
- the **page**, and the goals of its other sections, so this section doesn't do their job,
- **this section's goal**,
- the **images** this section may use, each one offered to one section only, so no image appears twice,
- the **source of truth**: the only facts the AI may state,
- the **visitor**, and the visit: their device, local time, language, and where they came from (a referrer or a campaign).

The AI is any OpenAI-compatible API ([server/ai/client.ts](server/ai/client.ts)). A queue limits how many calls run at once, because a page asks for all its sections together and providers refuse big bursts. A "busy" answer is retried a little later.

### 5. Stream, clean and check ([server/write/write.ts](server/write/write.ts), [client/slash.js](client/slash.js))

The reply streams back as it is written. On the server, [html-cleaner.ts](server/write/html-cleaner.ts) removes code fences, chatter before the first tag, and `<think>` blocks. A reply that doesn't start like HTML is never sent: the AI is asked once more, and after that the section stays as you wrote it.

In the browser, each section is built **out of sight, in its own Shadow DOM**, with the design kit's styles. Before it's shown, slash.js:

- removes scripts, event handlers, `javascript:` links, iframes and outside stylesheets,
- throws away the AI's own CSS for anything the kit decides (layout, sizes, colors, fonts),
- keeps only the images this section was given,
- applies your theme: accent color, palette, typeface, shapes and type scale.

### 6. Swap it in

Once a section is complete and checked, it replaces yours with a short fade. It keeps your section's `id`, so `#pricing` links still work. If nothing arrives in time (15 seconds by default), or anything fails, your original stays. A broken AI never means a broken page.

---

## Why sections get goals, not layouts

This is the idea Slash is built on.

Most "personalization" fills in a template: same layout, different words. "Hi Dana, here's how Postloom helps *fitness studios*." Every visitor gets the same page with a few nouns swapped. It's a mail merge.

Slash gives the AI each section's **goal** instead: *"Help them pick the right plan."* Not a layout, not a concept, not a headline to fill in. The concept, the form, the hierarchy and the words are the AI's decisions, made for this one visitor:

- for a **personal trainer**, the pricing section might become a timeline of their week, showing where the cheapest plan already covers them,
- for **a bank's head of marketing**, a side-by-side comparison of the team plans, with approvals and multiple brands up front,
- for **a founder**, one big statement and a single plan card.

Each one is a different *idea*, not the same layout with other words. A goal says what the section must achieve and leaves the AI room to be creative about how. A concept would answer the most interesting question before the AI even starts.

### What keeps that freedom from breaking your page

Creative freedom only works inside firm walls. Slash fixes everything that shouldn't vary:

| What | Decided by | So the AI can't… |
|---|---|---|
| The look | the design kit and your theme | pick colors, fonts, sizes or shadows. Code throws them away. |
| The layout | the kit's layout pieces | build grids of its own that break on a phone |
| The facts | your source of truth | invent prices, numbers, customers or promises |
| The links | the source of truth and site rules | link anywhere you didn't list |
| The images | your images, each offered to one section | reuse an image, or draw fake screenshots |
| The visitor | the instructions | tell people things about themselves ("you were a teacher") |
| Safety | slash.js, before anything is shown | run scripts or load anything from outside |

The instructions also hold a standard of craft: one idea per section, no filler, no hype words, no made-up sample content. Read them in [server/write/instructions.ts](server/write/instructions.ts). They are the most important file in the project.

### Writing a good goal

A goal says what the section should **achieve for the visitor**, not what it should contain.

| Instead of | Write |
|---|---|
| "Three feature cards with icons" | "Show how the product saves this visitor time and brings them customers" |
| "Pricing table with 3 plans" | "Help them pick the right plan for the size of their business" |
| "Testimonials carousel" | "Make them trust it, with proof from people like them" |
| "Hero with headline and CTA" | "Make them feel this was made for someone exactly like them, and get them to start the free trial" |

---

## Add Slash to your website

### 1. Run a Slash server

See [Deploying](#deploying). Every website you serve gets a folder in `sites/`, named by its id: `sites/mysite/site.json`. Start from [sites/example/site.json](sites/example/site.json).

### 2. Add the script tag

```html
<script src="https://your-slash-server/slash.js" data-site="mysite" defer></script>
```

| Attribute | |
|---|---|
| `data-site` | The site's id: its folder name in `sites/`. |
| `data-server` | Optional. The Slash server's address, when slash.js is served from somewhere else. By default it's wherever the script came from. |

### 3. Give sections a goal

```html
<section id="pricing" data-slash="pricing"
  data-slash-goal="Help them pick the right plan for the size of their business"
  data-slash-truth="#pricing-facts">
  …your normal pricing section…
</section>
```

| Attribute | |
|---|---|
| `data-slash` | The section's id: a short name, unique on the page. |
| `data-slash-goal` | What the section should achieve. This is what the AI writes for. |
| `data-slash-truth` | Optional. This section's facts: `#an-element-id` (JSON or plain text inside it), or the URL of a file. Without it, the page's facts are used. |

Any element can be a section, and a page can have as many as you like. Sections without `data-slash` are never touched.

### 4. Write down your facts

The source of truth is everything the AI may say about your business. Put the page's facts in one script tag:

```html
<script type="application/json" data-slash-page-truth>
{
  "company": "Postloom",
  "what": "Social media scheduling for any business",
  "plans": [{ "name": "Solo", "price": "$12/month", "limits": "1 brand, 3 accounts" }],
  "trial": "14-day free trial, no credit card required",
  "cta": { "label": "Start free trial", "url": "#signup" }
}
</script>
```

JSON or plain text both work. The more exact your facts are, the better: the AI states them precisely, and states nothing else.

### 5. Use the design kit (recommended)

The kit ([kit/](kit)) is a small set of CSS classes (`slash-wrap`, `slash-split`, `slash-bento`, `slash-h2`, `slash-btn`…) that the AI composes with. It is themed from site.json, so the visitor's sections look like your site. Build your own sections with it too, so yours and theirs look like one page:

```html
<link rel="stylesheet" href="https://your-slash-server/kit/slash-kit.css">
<link rel="stylesheet" href="https://your-slash-server/kit/slash-icons.css">
```

Every kit rule is scoped under `.slash` sections, so it won't touch the rest of your page. [kit/guide.md](kit/guide.md) is the short guide the AI reads: it's the best list of what's in it.

You can also bring your own kit (your stylesheets, plus a guide written for the AI), or use none, in which case the AI writes its own CSS from your theme. See `kit` below.

---

## site.json: a site's settings

Only `name` is needed. Everything else has a default. The file is read on every request, so edits apply without a restart.

```jsonc
{
  "name": "Postloom",
  "description": "What the business is, in a sentence or two.",

  // The look. The kit turns these into colors, type and shapes.
  "theme": {
    "accent": "#5B4BFF",   // your brand color
    "palette": "cool",     // "cool" or "warm" paper and ink
    "voice": "sans",       // "sans" or "serif" headlines
    "shape": "soft",       // "sharp", "soft" or "round" corners
    "scale": "regular"     // "regular" or "large" type
  },

  // "slash" (default): the built-in kit. "none": no kit.
  // Or your own: { "stylesheets": ["https://…/my-kit.css"], "guide": "my-kit-guide.md" }
  "kit": "slash",

  // Your images. "shows" tells the AI when to use each one.
  "images": [
    { "url": "/images/calendar.png", "width": 1600, "height": 1040, "shows": "The content calendar with a week of posts" }
  ],

  // Rules the AI must follow on this site.
  "rules": [
    "The main call to action is 'Start free trial' and links to #signup.",
    "Never promise results such as follower counts or revenue."
  ],

  // Facts for every page, when a page has none of its own.
  "truth": {},

  "identify": {
    "byIp": [],              // [] (default, off) or ["rb2b", "1lookup"]
    "byIpBudgetMs": 2500,
    "googleOneTap": true,    // needs GOOGLE_CLIENT_ID
    "oneTapWaitMs": 8000,    // then the welcome card shows too (Google can still answer). 0: wait for Google
    "welcomeCard": {         // false: no card. Every text below can be changed.
      "position": "bottom-left",
      "title": "Hi! What's your name?",
      "businessTypes": ["Fitness & wellness", "Agency", "Creator"],
      "snoozeDays": 7
    },
    "lookup": {
      "deep": true,          // also run the background sources
      "waitMs": 1500,        // how long sign-in waits for the fast sources
      "writeAfter": "full",  // "full": wait for the search (up to maxWaitMs). "fast": write right away.
      "maxWaitMs": 12000,
      "only": []             // limit the search to these sources, by name
    }
  },

  "writing": {
    "maxTokens": 4000,
    "targetTokens": 1300,        // the length the AI aims for
    "temperature": 0.75,
    "firstByteTimeoutMs": 15000, // keep the original if nothing arrives by then
    "cacheSeconds": 0            // > 0: reuse a section written for the same visitor
  },

  "aiImages": { "enabled": true, "style": "natural, warm photography, no text" }
}
```

---

## The AI: any OpenAI-compatible API

Set three variables (see [.env.example](.env.example)):

| Provider | `AI_BASE_URL` | `AI_MODEL` |
|---|---|---|
| Cerebras (default) | `https://api.cerebras.ai/v1` | `qwen-3.8-27b` |
| OpenAI | `https://api.openai.com/v1` | for example `gpt-5-mini` |
| Groq | `https://api.groq.com/openai/v1` | any Groq model |
| OpenRouter | `https://openrouter.ai/api/v1` | any model they list |
| Ollama (local) | `http://localhost:11434/v1` | any local model |

Speed matters more than usual here, because the visitor is watching. A section is about 1,300 tokens. On a fast provider it arrives in a second or two; on a slow one, raise `writing.firstByteTimeoutMs`.

`AI_MAX_CONCURRENT` (6 by default) limits how many sections are written at once across all visitors. Raise it if your provider allows more.

---

## Optional modules

Each one is off until you give it a key. Slash works with none of them.

### Visitor lookup by IP

`RB2B_API_KEY`, `ONELOOKUP_API_KEY`, and `"byIp": ["rb2b", "1lookup"]` in site.json.

The server asks [RB2B](https://www.rb2b.com) and then [1Lookup](https://www.1lookup.io) whether the visitor's IP address belongs to a known person, mostly people at work in the US. When it does, the page is written for them with no sign-in at all. Local and private addresses are never sent. Both share one time budget (`byIpBudgetMs`, 2.5 seconds), so a slow provider never holds the page up.

### Profile search

Each source runs only when its key is set. To add a source, write a file that exports a `Source` ([server/lookup/source.ts](server/lookup/source.ts)) and add it to [server/lookup/sources/index.ts](server/lookup/sources/index.ts).

| Source | Key | When | Trust |
|---|---|---|---|
| Gravatar | `GRAVATAR_API_KEY` (optional) | fast | 90 |
| Social profiles (1Lookup) | `ONELOOKUP_API_KEY` | last | 85 |
| People Data Labs | `PDL_API_KEY` | fast | 80 |
| Apollo | `APOLLO_API_KEY` | fast | 78 |
| Hunter | `HUNTER_API_KEY` | fast | 75 |
| RB2B, by email | `RB2B_API_KEY` | fast | 70 |
| 1Lookup, by email | `ONELOOKUP_API_KEY` | fast | 60 |
| The company's website | (none) | deep | 50 |
| Web search, checked by the AI | `EXA_API_KEY` and `AI_API_KEY` | deep | 40 |
| Rough location, from the IP | `IPINFO_TOKEN` (optional) | fast | 30 |

### AI images

`OPENAI_API_KEY`. The page's first section may ask for one photo (`<img data-slash-image="…what to photograph…">`). It's made once the section is on screen and fades in when ready, so it never holds the page up. Images are saved in `.cache/images` and reused. Set the style in `aiImages.style`.

---

## Privacy

Personalizing for a person means knowing something about them. Slash is built to know as little as it needs, and to keep less.

- **The IP lookup is off by default.** Identifying people from their IP address without asking is regulated in many places (the GDPR in Europe, state privacy laws in the US). Check what applies to you, and say it in your privacy policy, before you turn it on.
- Google One Tap and the welcome card are the visitor's own choice. The welcome card can be skipped, and "Not now" hides it for a week.
- Only **work facts and public profiles** are kept. Phone numbers, street addresses, birth dates, and anything about family, health, religion, politics or money are dropped by [clean.ts](server/lookup/clean.ts), and free text is scrubbed of emails and phone numbers.
- The AI is told never to show visitors facts about themselves. It speaks about their work, not about them.
- Profiles live **in the server's memory**, for 30 days at most, and are gone on a restart. Nothing is written to a database.
- `Slash.forgetMe()` forgets the visitor in the browser and on the server. Give your visitors a link to it.
- Set `ALLOWED_ORIGINS` so only your websites can use your server, and keep `RATE_LIMIT_PER_MINUTE` on.

---

## slash.js in your own code

```js
Slash.state           // the visitor, how they were found, and every section's state
Slash.showOriginal(true)   // show your original sections (false: the visitor's versions)
Slash.rewrite()       // write every section again: a new take
Slash.forgetMe()      // forget this visitor, here and on the server
Slash.signOut()       // forget them, and stop Google from signing them straight back in
```

Events, on `document`:

| Event | `event.detail` |
|---|---|
| `slash:ready` | the site's public settings |
| `slash:identity` | `{ visitor, trace }`: who is visiting, and how they were found |
| `slash:lookup` | `{ status: 'running' \| 'done' }` |
| `slash:section` | `{ id, state, stats, error }`, where state is `waiting`, `writing`, `streaming`, `done` or `error` |
| `slash:done` | every section has finished |
| `slash:rewritten` | sections below the screen were written again with new facts |
| `slash:welcome-card` | `{ action: 'shown' \| 'sent' \| … }` |
| `slash:view` | `{ original }`, after `showOriginal` |

While a section is being written, its element has `data-slash-state="waiting"`, `"writing"` or `"streaming"`. Use it to show a quiet sign that something is coming, as the example does in [example/example.css](example/example.css).

---

## Deploying

The server is plain Node with no build step. It runs anywhere Node 20.12+ or Docker runs.

**Docker**

```bash
docker build -t slash .
```

```bash
docker run -p 3000:3000 --env-file .env slash
```

**Railway, Render, Fly.io**: point them at the repository. They pick up the Dockerfile. Set your variables in their dashboard.

**Any Node host**: `npm ci --omit=dev`, then `npm start`.

Then add your site's folder to `sites/`, set `ALLOWED_ORIGINS` to your website's address, and add the script tag. If you use Google One Tap, add your website's address to the OAuth client's authorized JavaScript origins in Google Cloud.

One server can serve many websites: one folder in `sites/` each.

---

## How the code is organized

The code is written to be read. Every file starts with a comment that says what it does and why, and the folders follow the steps above.

```
client/slash.js           the one script: read the page, identify, write, check, swap in
kit/                      the design kit: slash-kit.css, slash-icons.css, guide.md (for the AI), fonts

server/
  main.ts, app.ts         start the server; the routes and static files
  config.ts               every environment variable, in one place
  sites.ts                read sites/<id>/site.json and fill in the defaults
  types.ts                the shapes everything shares: Site, VisitorProfile, …
  security.ts             allowed websites and the rate limit

  routes/                 the HTTP API: config, identify, write, images
  identify/               2. who is visiting: by IP, Google, the welcome card
  lookup/                 3. the profile search: sources, cleaning, merging
  write/                  4–5. the prompt, the instructions, cleaning the stream
  ai/                     the AI client (queue and retries) and the mock AI
  images/                 AI images

sites/example/            the example site's settings
example/                  the example page
test/unit/                fast tests, no network: npm test
test/e2e/                 the whole thing in a real browser, with the mock AI: npm run test:e2e
```

---

## Contributing

Issues and pull requests are welcome. The one rule: **readability comes first.** This code is meant to be read by someone who has never seen it, so:

- small functions with names that say what they do,
- a comment for every *why* the code can't say by itself,
- plain words in names, comments and messages,
- no clever code where obvious code works.

Before you open a pull request:

```bash
npm run typecheck && npm test && npm run test:e2e
```

The browser tests use [Playwright](https://playwright.dev). Install its browser once with `npx playwright install chromium`.

## License

[MIT](LICENSE)
