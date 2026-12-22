# Visual direction: from a mood to a concept somebody can judge

Guidance (not rules) for the interview's UX block, for brownfield UI audits, and for generating the
project's `frontend-craft` skill. Load it only when a component has a UI archetype (`web-frontend`,
`mobile-app`, `desktop-app`, or `game` menus). The enforceable invariants are the `FE-*` rules in
`packs/rules/frontend.md`; this file helps decide what the screens should look like.

A direction like "calm and trustworthy" decides nothing: every real choice falls back to a default,
and the result looks like every other generated interface. What the harness records is a **concept**:
colors with values, typefaces, a layout idea and one signature, chosen by the user from real options.
Rules that only forbid things do not produce good screens either. Decide, build, look, improve.

## 1. Arriving at a concept

1. **Is there a design system or a brand?** Then follow it: put it in `ux.system`, extract its colors,
   type, spacing, radius and icons into the token source, and skip to §5. Never propose a rebrand
   unasked. The rest of this section is for products without one.
2. **Learn the subject — at most three questions:** who uses it and how often (daily operator or
   occasional visitor); the dominant surface (dense data, reading, a decision, something done standing
   up with a phone); constraints (logo or colors, regulated tone, accessibility duties, markets).
   Collect the product's own things too: its objects, places, documents, words. Good concepts come
   from there — a repair can be the paper tag on the machine, a ledger can be a ledger.
3. **Load the design skill** if one was approved (`references/skillset.md`), and let it lead.
4. **Write two concepts that differ in structure**, not two color schemes. For each:

   | Field (`ux.concept`) | What it must say |
   | :--- | :--- |
   | `subject` | the product's world: its people, objects and words |
   | `palette` | 4–6 named colors with hex values, and which one owns large areas |
   | `type` | typefaces and what each is for; open license, or the licensed brand face |
   | `layout` | how the main screen is organized on a phone **and** on a desktop |
   | `signature` | the one element people would remember, tied to the subject |
   | `rejected` | the default this replaces, and why it did not fit |

5. **Attack both before showing them.** Would this concept fit any other product? Is it one of the
   defaults of §4? Can text be read on those colors (4.5:1)? Rewrite the weak part.
6. **Show the user both, recommended first**, with colors as swatches or a quick sketch of the main
   screen if your agent can draw one. Their choice goes to `ux.concept`, the other to the ADR.
   Without an answer, use the recommended one and mark it `assumed`.

Example of the difference, for the job list of a repair shop:

> **Too vague to build:** "Precise and trustworthy. Neutral surfaces, one accent, clear typography."
>
> **A concept:** Bench gray `#E9ECE6`, ink `#1B211E`, tag yellow `#F2C230` for the job in hand, steel
> `#5B6B70` for what waits on somebody else, green `#1F7A4D` only for delivered. Barlow Condensed for job
> numbers and statuses, Barlow for the rest. Every job is the paper tag that hangs on the machine, with its
> number large enough to read from across the bench. Phone: one tag, its next action under the thumb.
> Desktop: tags grouped by who has to act, the open one pinned beside them with parts and messages.
> Rejected: a row of totals above a table; nobody at a bench reads totals first.

## 2. Directions as vocabulary

Names to talk with, not styles to apply. A concept usually starts near one of these and leaves it.

| Direction | Personality | Density | Often fits | Turns generic when |
| :--- | :--- | :--- | :--- | :--- |
| Warm Editorial | crafted, human, confident | comfortable | hospitality, local services, publishing | it is cream, a serif and terracotta |
| Swiss Precision / Ops | exact, calm, data-first | compact | finance back-office, logistics, admin | it is gray cards with one blue button |
| Clinical Calm / Trust | reassuring, legible, unhurried | regular | health, insurance, legal, HR, education | it is white, teal and empty |
| Tactile Mobile-First | immediate, thumb-friendly | large targets | booking, checkout, ordering, field work | the desktop is the same column, centered |
| Technical Mono | precise, fast, keyboard-driven | compact | developer tools, observability, security | it is near-black with one neon accent |
| Bold Consumer | energetic, opinionated | comfortable | consumer apps, fitness, entertainment | it is a gradient with big rounded cards |
| Civic Plain | plain, inclusive, fast anywhere | single column | government, utilities, public services | — plain is the point; add a brand accent |

Mix only along real surface boundaries (a marketing site and the signed-in app), with one token source.
Games take the direction of their art; the table applies to their menus, store and settings.

## 3. Choosing the component kit

Ask always, unless a kit is already installed: `node "$SKILL_DIR/scripts/skillset.mjs" --plan <plan.json>`
prints the options for the stack, when each fits and what it costs. The kit gives behavior and
accessibility; the concept gives the look. **Retheme before the first screen** — tokens, type, radius,
density — because an untouched kit is the most common reason two products look the same. Record the
choice in `ux.kit`; "own components" is a valid answer when it says why.

## 4. What makes a screen look generic

| Signal | Do instead |
| :--- | :--- |
| Purple→indigo→cyan gradient hero, gradient text | A palette taken from the product's world; a gradient only as part of the concept |
| Cream background, serif titles, terracotta accent; or near-black with one neon accent | The current defaults of generated interfaces. Use them only when the subject asks for them |
| Neon glow shadows, glassmorphism on content | Elevation tokens: 1 px border or one soft shadow; blur only behind overlays |
| Hero + "Supercharge your workflow" + three icon cards | Show the product: real screen or interactive preview, a concrete workflow, real proof |
| Lorem ipsum, "John Doe", "Acme", round fake numbers | Realistic domain fixtures: diverse names, plausible values, long/empty/zero edge cases |
| Emoji as icons, mixed icon sets, icons in colored circles | One icon set, one size scale, consistent stroke; icons only where they aid scanning |
| Rainbow badges, status colors as decoration | One hue, one meaning; danger reserved for risk; status always with text or an icon |
| Gray everywhere, the brand color only on one button | Let the identity own a surface: a header, a panel, the filled state |
| States told apart only by a small label | Different fill, shape or position, so open and settled read at a glance |
| Phone column centered in an empty desktop page | Decide what the extra width is for: the next step, the context, the comparison |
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

The list describes habits, not forbidden shapes. Each of these is right for some product; it is wrong
when it is there because nothing was decided.

## 5. Recording the decision

**Tokens — one source of truth.** Three tiers: primitive ramps (`stone-50…950`, `cobalt-500`) →
semantic roles used by code → optional component tokens. Code uses semantic tokens only (FE-UI-02).
Store as DTCG JSON when several platforms consume it and generate CSS, Tailwind, Compose, SwiftUI or
Flutter themes from it. Minimum semantic set:

```css
:root {
  --color-bg: …; --color-bg-subtle: …; --color-surface: …; --color-surface-raised: …;
  --color-fg: …; --color-fg-muted: …; --color-border: …; --color-ring: …;
  --color-brand: …; --color-brand-fg: …;                               /* the identity: may own surfaces */
  --color-success: …; --color-warning: …; --color-danger: …; --color-info: …;  /* status only */
  --font-display: …; --font-body: …; --font-mono: …;
  --text-xs … --text-3xl; --space-1 … --space-12; --radius-sm; --radius-md; --radius-lg;
  --shadow-overlay: …; --duration-fast: 150ms; --duration-base: 220ms; --ease-out: …;
}
[data-theme="dark"] { /* same names, re-tuned values */ }
```

Ship the contrast test with the tokens: every foreground/background pair, every theme (FE-A11Y-03).

**ADR `docs/adr/NNNN-visual-direction.md`** — context (users, surfaces, constraints); decision
(the concept, per surface); palette (brand hue, neutral temperature, status hues, measured contrast of
key pairs per theme); type (families, licenses, scale, self-hosted loading); density, radius,
elevation, icon set; motion policy; adopted skills; the concept that lost and why;
owner and review triggers (rebrand, new surface, accessibility audit findings).

**The project's `frontend-craft` skill** (`harness/skills/frontend-craft/SKILL.md`) is generated from
the plan's `ux` fields: adopted skills and when to load each, the concept, where tokens live, the kit,
how to plan, build and **look at** a screen, and the done checklist. Details stay in the ADR and the
token files. Edit it when the concept evolves; run `harness sync` afterwards.

**Seeing the result.** `verify` includes a `look` step for UI projects: it fails while a changed screen
was not seen. `harness look` takes the pictures with a browser already on the machine. Check during
setup that one is found (`node harness/bin/harness.mjs look <any local url>`); if none is, tell the user
the options it prints. A harness that cannot see its screens cannot keep them good.
