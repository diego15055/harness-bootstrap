# UX direction: visual directions, anti-slop catalogue, design-skill composition

Guidance (not rules) for the interview's UX block, for brownfield UI audits, and for generating the
project's `frontend-craft` skill. Load it only when a component has a UI archetype (`web-frontend`,
`mobile-app`, `desktop-app`, or `game` menus). The enforceable invariants are the `FE-*` rules in
`packs/rules/frontend.md`; this file helps decide what the tokens and screens should look like.

## 1. Choosing a direction

1. **Brownfield — derive, don't impose.** If a brand, design system or token set exists, extract it
   (colors, type, spacing, radius, elevation, icon set) into the token source, name the closest
   direction below only as shared vocabulary, and fix inconsistencies. Never propose a rebrand unasked.
2. **Greenfield — ask at most three questions:** who uses it and how often (daily operator vs.
   occasional visitor); the dominant surface (dense data, reading, conversion flow, on-the-go mobile);
   constraints (existing logo or colors, regulated tone, accessibility obligations, target markets).
3. **Propose one or two directions**, recommended first, each with a one-line rationale tied to the
   answers and a five-line preview: palette roles, type pair, density, radius, one signature detail.
4. **Mix only along real surface boundaries** (e.g., Warm Editorial marketing site + Swiss Precision
   authenticated app), sharing one token source and one brand hue.
5. **Record before building** (§5): tokens + ADR + `frontend-craft`. No screen is built on defaults.

## 2. Curated directions

| Direction | Personality | Density | Recommend for |
| :--- | :--- | :--- | :--- |
| Warm Editorial | crafted, human, confident | comfortable | hospitality, local services, creative SaaS, publishing, lifestyle commerce |
| Swiss Precision / Ops | exact, calm, data-first | compact | fintech back-office, ERP, logistics, analytics, admin consoles |
| Clinical Calm / Trust | reassuring, legible, unhurried | regular | health, insurance, legal, HR, education, users under stress |
| Tactile Mobile-First | immediate, thumb-friendly | regular, large targets | booking, checkout, ordering, onboarding, field work |
| Technical Mono / Dev-tool | precise, fast, keyboard-driven | compact | developer tools, observability, security consoles, API portals |
| Bold Consumer | energetic, opinionated, memorable | comfortable | consumer apps, D2C brands, fitness, entertainment, social |
| Civic Plain | plain, inclusive, fast anywhere | regular, single column | government, public services, utilities, non-profits, mass-market banking |

Palettes below are expressed as roles, not hex values: choose concrete values with the user, build
ramps in OKLCH for even lightness steps, and prove contrast with the token test (FE-A11Y-03).
Font suggestions are open-licensed examples; a licensed brand face always wins.

**Warm Editorial** — Palette: warm stone/ivory surfaces, charcoal or espresso in dark mode (never
`#000`), warm near-black text, one restrained accent (terracotta, amber, ochre, olive, deep green).
Type: expressive serif display (Fraunces, Newsreader, Source Serif 4, Literata) + calm sans for UI
(Source Sans 3, Instrument Sans, Public Sans). Shape: radius 6–10 px, hairline dividers over shadows,
real photography. Avoid: dense tables in this style; cream backgrounds with low-contrast gray text.

**Swiss Precision / Ops** — Palette: cool neutrals (zinc, slate), white or near-white surfaces, 1 px
borders, one technical accent (cobalt or emerald) used sparingly; status colors carry all meaning.
Type: neo-grotesque (Inter, IBM Plex Sans, Geist) or the system stack, mono for IDs, `tabular-nums`
everywhere. Shape: rows 32–40 px, radius 4–6 px, strict grid, sticky table headers, keyboard
shortcuts, left-aligned everything. Avoid: first-time consumer funnels (reads cold and dense).

**Clinical Calm / Trust** — Palette: airy light surfaces, soft but generous contrast (aim ≥ 7:1 for
body text), one sober accent (teal, petrol, navy); warning and danger only for genuine risk.
Type: highly legible humanist sans (Atkinson Hyperlegible, Source Sans 3, Noto Sans), 16–18 px body,
no thin or condensed weights. Shape: generous spacing, step-by-step flows, confirmation summaries,
plain language. Avoid: playful illustration, urgency patterns, red for non-critical states.

**Tactile Mobile-First** — Palette: platform-native neutrals, one vivid brand color for the primary
action, clear pressed and selected states, full dark-mode parity. Type: platform system fonts
(SF Pro, Roboto) or a friendly sans (Plus Jakarta Sans, Manrope); large titles; inputs ≥ 16 px.
Shape: bottom-anchored primary actions, bottom sheets, ≥ 44 pt / 48 dp targets, haptics on commit,
short steps with visible progress. Avoid: desktop-style tables and hover-only affordances.

**Technical Mono / Dev-tool** — Palette: dark-first with full light parity; graphite surfaces in
three elevation steps (never pure black); one signal accent (green, amber or electric blue — not a
purple gradient); syntax-like semantic hues. Type: mono for code, IDs, logs and numbers (JetBrains
Mono, IBM Plex Mono, Geist Mono) + clean sans for UI. Shape: compact, command palette (⌘K), inline
key hints, split panes, copy buttons on identifiers. Avoid: non-technical audiences.

**Bold Consumer** — Palette: one saturated signature color (never the default purple-cyan) against
strong off-black/off-white neutrals; large color fields on marketing, restraint inside the product.
Type: characterful display face (Bricolage Grotesque, Syne, Unbounded, or a licensed brand font) +
neutral sans body; high scale contrast. Shape: pick big radii or none, consistently; one illustration
or photo style; micro-interactions only at key moments. Avoid: regulated or high-stakes flows — switch
to Clinical Calm inside them.

**Civic Plain** — Palette: near-monochrome, one strong action/link color, very high contrast,
underlined links. Type: one legible sans (Public Sans or the system stack), base 16–19 px, short
lines. Shape: single column, one thing per page, progressive disclosure, no decorative imagery, works
on slow networks and old devices. References: GOV.UK Design System, U.S. Web Design System (USWDS).
Avoid: products that must project a distinctive brand — add a brand accent instead.

### Segment → direction

| Segment | Recommend | Alternative / mix |
| :--- | :--- | :--- |
| Fintech, ERP, logistics, B2B operations | Swiss Precision | Technical Mono for power-user tools |
| Developer tools, observability, security | Technical Mono | Swiss Precision |
| Health, insurance, legal, HR | Clinical Calm | Civic Plain for broad public audiences |
| Government, utilities, non-profit | Civic Plain | Clinical Calm |
| Hospitality, local services, creative, publishing | Warm Editorial | Tactile Mobile-First for booking flows |
| Consumer marketplace, D2C, fitness, social | Bold Consumer | Tactile Mobile-First for checkout |
| Education | Clinical Calm (admins, adult learners) | Bold Consumer (young learners) |
| Internal tools and back-offices | Swiss Precision | — |
| Games (menus, store, settings) | Bold Consumer, adapted to the art direction | Technical Mono for internal tooling |

## 3. Anti-slop catalogue

| Slop signal | Do instead |
| :--- | :--- |
| Purple→indigo→cyan gradient hero, gradient text | Flat brand surface; a brand gradient only if recorded in the ADR, one subtle hue shift |
| Neon glow shadows, glassmorphism on content | Elevation tokens: 1 px border or one soft shadow; blur only behind overlays |
| Hero + "Supercharge your workflow" + three icon cards | Show the product: real screen or interactive preview, a concrete workflow, real proof |
| Lorem ipsum, "John Doe", "Acme", round fake numbers | Realistic domain fixtures: diverse names, plausible values, long/empty/zero edge cases |
| Emoji as icons, mixed icon sets, icons in colored circles | One icon set, one size scale, consistent stroke; icons only where they aid scanning |
| Rainbow badges, status colors as decoration | Neutral category badges; semantic colors only for status, always with text |
| Everything is a card; cards inside cards | Group with whitespace, dividers and headings; cards only for repeatable, actionable objects |
| Everything centered, same size and weight | Left-aligned reading flow; clear title / section / body / label levels |
| Pure `#000` dark mode with flat `#222` cards | Off-black base, 2–3 elevation steps, accent re-tuned for dark backgrounds |
| Proportional digits in tables and prices; jittering counters | `tabular-nums`, right-aligned numeric columns, units and locale-aware formatting |
| Several primary buttons in one view | One primary action per view; clear secondary and tertiary styles |
| Fade/slide-in on every scroll section | Motion only for state changes and spatial continuity, 150–300 ms, reduced-motion aware |
| "Something went wrong", "Submit", "Click here" | Say what happened and what to do; buttons name the outcome |
| KPI row of four identical cards with decorative sparklines | KPIs that answer named domain questions, with period, comparison and units |
| Oversized radius + heavy shadow on everything | One radius scale matched to the direction; shadows reserved for overlays |
| Generic 3D blobs and abstract stock illustrations | Real product imagery, or none; illustration only with a defined style |
| Default font, no scale, random sizes (13, 15, 17 px) | Token type scale of 5–7 steps, at most two families |

## 4. Composing with installed design skills

The harness must work in any agent with no extra skills installed. When good design skills exist,
compose with them instead of duplicating them.

1. **Discover once, during the interview.** List what the agent can load — each agent's skill, rule
   and instruction locations (see `references/agent-adapters.md`), plugin skills, and design MCP
   servers (Figma, Storybook). Read names and descriptions only. Typical matches: `frontend-design`
   (aesthetic exploration), `modern-web-guidance` (modern HTML/CSS, forms, dialogs, accessibility),
   company design-system skills, data-visualization skills.
2. **Precedence:** company design system and brand guidelines → the project's direction ADR and
   tokens → installed skills' methods → defaults in this file. Harness `FE-*` MUST rules override
   any skill; a conflict becomes a recorded ADR deviation, never a silent override.
3. **Reference, never copy.** `frontend-craft` gets a "Load before UI work" list: skill name, when
   to load it, which question it answers — one line each — plus a fallback ("if unavailable, follow
   section N of this skill"). Copied content drifts and wastes context.
4. **Don't require installs.** Suggest an optional skill at most once; record the answer in
   `docs/PROJECT-BRIEF.md`.
5. **Design tools.** If design lives in Figma or Penpot, export variables to the token source (DTCG
   JSON); code tokens stay canonical, and the sync direction is written in the ADR.
6. **Agent-agnostic.** `harness sync` mirrors `frontend-craft` into each agent's format; external
   skills are referenced by name so agents without them still get the fallback.

## 5. Recording the direction

**Tokens — one source of truth.** Three tiers: primitive ramps (`stone-50…950`, `cobalt-500`) →
semantic roles used by code → optional component tokens. Code uses semantic tokens only (FE-UI-02).
Store as DTCG JSON when several platforms consume it and generate CSS, Tailwind, Compose, SwiftUI or
Flutter themes from it. Minimum semantic set:

```css
:root {
  --color-bg: …; --color-bg-subtle: …; --color-surface: …; --color-surface-raised: …;
  --color-fg: …; --color-fg-muted: …; --color-border: …; --color-ring: …;
  --color-brand: …; --color-brand-fg: …;                               /* the 10% — one hue */
  --color-success: …; --color-warning: …; --color-danger: …; --color-info: …;  /* status only */
  --font-display: …; --font-body: …; --font-mono: …;
  --text-xs … --text-3xl; --space-1 … --space-12; --radius-sm; --radius-md; --radius-lg;
  --shadow-overlay: …; --duration-fast: 150ms; --duration-base: 220ms; --ease-out: …;
}
[data-theme="dark"] { /* same names, re-tuned values */ }
```

Ship the contrast test with the tokens: every foreground/background pair, every theme (FE-A11Y-03).

**ADR `docs/adr/NNNN-visual-direction.md`** — context (users, surfaces, constraints); decision
(direction per surface); palette (brand hue, neutral temperature, status hues, measured contrast of
key pairs per theme); type (families, licenses, scale, self-hosted loading); density, radius,
elevation, icon set; motion policy; installed skills composed with; rejected alternatives and why;
owner and review triggers (rebrand, new surface, accessibility audit findings).

**The project's `frontend-craft` skill** (`harness/skills/frontend-craft/SKILL.md`, ≤ ~700 tokens;
details stay in the ADR and token files):

1. **Load before UI work** — installed skills with when-to-load lines and fallbacks (§4).
2. **Direction** — four or five lines summarizing the ADR, with its link.
3. **Tokens** — where they live, semantic names to use, literals that are banned.
4. **Kit inventory** — component → import path; "search here before creating anything" (FE-UI-01).
5. **Anti-slop checklist** — the eight catalogue rows most relevant to the chosen direction.
6. **Done checklist** — `harness rules-for <file>`; four states (FE-UX-01); labels, keyboard and
   contrast (FE-A11Y-*); `tabular-nums`; realistic fixtures; `harness verify --fast` green.
