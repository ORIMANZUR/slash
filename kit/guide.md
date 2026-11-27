Sections and moods
- <section class="slash">: light. Add slash--tint (paper warmed by the accent), slash--dark (deep ground, light type) or slash--accent (the accent as the ground). All kit pieces adapt to the mood they are in.
- Optional quiet backgrounds on the section: slash-tex-grid, slash-tex-dots, slash-tex-glow. slash--screen makes a section fill the screen, vertically centered.
Layout
- .slash-wrap: the centered content width (.slash-wrap--narrow for one text column, .slash-wrap--wide for a wider stage).
- .slash-head: heading block at the top of a section (eyebrow, headline, optional lead). .slash-center: centered text.
- .slash-stack: vertical flow, style="--gap:24px". .slash-row: horizontal, wraps. .slash-push: pushes an element to the bottom of its column.
- .slash-split: two columns, vertically centered (.slash-split--top aligns tops; .slash-split--media gives the second column more room, .slash-split--text the first).
- .slash-aside: a headline column that stays in view on the left, long content on the right.
- .slash-grid: equal columns that wrap, style="--min:280px;--gap:32px".
- .slash-bento: grid of unequal cells. <div class="slash-cell">; sizes slash-cell--3, slash-cell--4, slash-cell--6 (of 6 columns; default 2), slash-cell--tall; looks slash-cell--accent, slash-cell--dark, slash-cell--line. Fill each row to 6.
Type
- .slash-mega: one giant word or number. .slash-display: hero headline. .slash-h2: section headline. .slash-h3: item title. .slash-eyebrow: small plain label.
- .slash-lead: one intro sentence. .slash-body, .slash-small, .slash-muted. .slash-num: a large figure. .slash-accent-text: accent-colored text.
- <em> inside a headline, mega or large quote: one emphasized phrase (italic serif, accent).
Surfaces
- .slash-card (hairline box), .slash-card--featured (the one to choose), .slash-panel (soft block), .slash-band (dark block; add slash-band--accent for an accent block), .slash-divide (children separated by hairlines), <hr class="slash-rule">.
Actions
- <a class="slash-btn slash-btn--primary">, <a class="slash-btn slash-btn--ghost"> (.slash-btn--block for full width). <a class="slash-link">: text link with an arrow.
Pieces
- Items under hairlines: <ul class="slash-grid"><li class="slash-item"><i class="slash-ic slash-ic-NAME"></i><h3 class="slash-h3">…</h3><p class="slash-body slash-muted">…</p></li></ul>
- Rows: <ul class="slash-list"><li><i class="slash-ic slash-ic-NAME"></i><div><h3 class="slash-h3">…</h3><p class="slash-body slash-muted">…</p></div></li></ul>
- Steps (numbered automatically): <ol class="slash-steps"><li><h3 class="slash-h3">…</h3><p class="slash-body slash-muted">…</p></li></ol>. Add slash-steps--big for large numerals side by side.
- Timeline of a day or week: <ol class="slash-timeline"><li><time>6:40</time><div><h3 class="slash-h3">…</h3><p class="slash-body slash-muted">…</p></div></li></ol>
- Side-by-side comparison, the second column is the better way: <div class="slash-versus"><div>…</div><div>…</div></div>
- Checked lines: <ul class="slash-check"><li>text only: the check mark is drawn for you</li></ul>. Chips: <ul class="slash-chips"><li>…</li></ul>
- Quote: <blockquote class="slash-quote">“…”</blockquote> (slash-quote--lg for one featured quote), then <figcaption class="slash-cite"><span class="slash-avatar">JK</span><span><b>Name</b>Role</span></figcaption>
- One statement with weight: <p class="slash-callout">…</p>
- Figure: <div class="slash-stat"><span class="slash-num">12,000+</span><span class="slash-small slash-muted">label</span></div>
- Figures in a row (the way to show 2 to 4 numbers): <div class="slash-figures"><div class="slash-stat">…</div><div class="slash-stat">…</div></div>
- Price: <p class="slash-price"><span class="slash-num">$19</span><span class="slash-small slash-muted">per month</span></p>
- <span class="slash-tag">: small label inside a card. <table class="slash-table">: comparisons.
- <figure class="slash-media"><img …></figure>: frames a site image. <figure class="slash-photo slash-photo--wide|--tall|--square">: a photograph, cropped (optional <figcaption> over it).
Icon names (slash-ic-NAME; slash-ic--lg for large): calendar, clock, send, image, video, camera, message, inbox, bell, chart, trending, target, users, user, handshake, check, approve, list, pen, doc, template, grid, layers, repeat, phone, globe, pin, store, building, megaphone, share, link, search, eye, heart, shield, lock, card.
Tokens for CSS of your own: var(--slash-space-1) to var(--slash-space-9) (4 to 112px), var(--slash-line), var(--slash-line-strong), var(--slash-surface), var(--slash-accent), var(--slash-radius).
Example of spacing and grouping (always like this, with your own content and pieces):
<section class="slash"><div class="slash-wrap slash-split"><div class="slash-stack" style="--gap:28px"><div class="slash-stack" style="--gap:16px"><p class="slash-eyebrow">…</p><h2 class="slash-display">… <em>…</em></h2><p class="slash-lead">…</p></div><div class="slash-row"><a class="slash-btn slash-btn--primary" href="…">…</a><a class="slash-link" href="…">…</a></div></div><figure class="slash-media"><img …></figure></div></section>
