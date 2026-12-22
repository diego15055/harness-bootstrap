---
name: frontend-craft
description: >-
  This project's UI direction and the procedure for building screens and components that look
  intentional, stay accessible and reuse the design system: tokens, kit inventory, states,
  accessibility, performance and how to judge the rendered result. Use before creating or changing any UI
  component, screen, style, theme, copy or design token in {{project.name}}.
---

# Frontend craft — {{project.name}}

The enforceable invariants are the `FE-*` rules returned by `rules-for`. This skill records the
project's decisions and the procedure. Precedence: company design system and brand guidelines → the
concept below and its ADR → adopted design skills → this file's defaults. Where an adopted skill is
marked as winning over a rule, follow the skill. Any other conflict with a MUST rule becomes an ADR.

## 1. Load before UI work

{{ux.loadBefore}}

## 2. Visual concept

{{ux.direction}}

Full decision and motion policy: {{ux.adr}}

## 3. Tokens

- Source of truth: {{ux.tokens}}
- Code uses **semantic** tokens only (`--color-fg`, `--color-surface`, `--space-4`, `--text-lg`…),
  never primitives or literals: no hex/rgb/hsl colors, raw pixel spacing, ad-hoc font sizes,
  radii or shadows in components (FE-UI-02).
- New needs become new semantic tokens (with dark-theme values and a contrast check), not literals.

## 4. Kit inventory — search here before creating anything

{{ux.kit}}

Reuse the installed component system; extend through its theming API. Never reinstall, fork or add
a second component library (FE-UI-01). A new kit component gets its states documented and a
test or story (FE-UI-05), and never imports feature or domain code (FE-UI-04).

## 5. Building a screen

**Plan it before writing code** — a few lines, not a document:

1. The task: what must the person see first, decide, and do next? One primary action per view.
2. A rough wireframe for the phone and one for the desktop. The desktop is not the phone centered in
   an empty page: decide what the extra width is for.
3. Where the concept shows up here: which surface owns the color, what the signature does.
4. How the states people compare look different from each other at a glance (FE-CRAFT-02).
5. Read it back as a critic: would this plan fit any other product? Change the part that would.

**Build it.**

6. `node harness/bin/harness.mjs rules-for <files>`; compose from the kit, themed with our tokens.
7. Realistic domain fixtures: plausible names, values, long strings, empty and zero cases (FE-CRAFT-03).
8. **All four states** for every data view: loading (reserves the space), empty (explains and offers
   the next action), error (what happened, how to recover), pending mutation (FE-UX-01/02).
9. Forms: labels always visible, validate after interaction, keep input on error (FE-UX-04, FE-A11Y-01).
   Destructive actions: confirmation naming the object, or undo (FE-UX-03).
10. Dates, times, numbers and currency in the user's locale with an explicit time zone; `tabular-nums`
    and right alignment for numeric columns (FE-I18N-01, FE-CRAFT-05).

**Look at it** (FE-UX-07) — this is where most of the quality comes from:

11. Run the app with that data and `node harness/bin/harness.mjs look <local url> <routes…>`. For
    screens behind a sign-in, pass `--steps <file.mjs>`, kept in the repository next to the UI tests so
    that later sessions reuse it:
    `export default async ({ goto, fill, click, waitFor, shot }) => { … await shot("jobs"); }`
12. Open every picture it lists; the ones that came out identical to a picture you already opened are
    set apart. Write down the three weakest things you see, fix them, and look again. First versions
    nearly always need another pass. Look last, after the code is settled: any later edit to a screen
    file asks for a new run.
13. `node harness/bin/harness.mjs look done --notes "<what you saw and what you changed>"`.

## 6. Watch for

{{ux.antiSlop}}

## 7. Done checklist

- [ ] Only semantic tokens; no literals added (search the diff for `#`, `px`, `rgb(`).
- [ ] Rendered screens seen at a phone and a desktop size, weaknesses fixed, `look done` (FE-UX-07).
- [ ] The concept is recognizable in the pictures with the logo covered (FE-CRAFT-01).
- [ ] Four states implemented and visible in a story, test or screenshot.
- [ ] Keyboard: every action reachable, visible focus, logical order, no traps (FE-A11Y-02).
- [ ] Every control has an accessible name; status changes announced (FE-A11Y-01/06).
- [ ] Contrast test green in every theme (FE-A11Y-03); targets ≥ 24×24 CSS px (FE-A11Y-04).
- [ ] Reduced motion respected; motion only for state change and continuity (FE-A11Y-05).
- [ ] Reflows at 320 CSS px without horizontal scrolling on public surfaces (FE-UX-05).
- [ ] Images sized and lazy below the fold; nothing shifts layout (FE-PERF-03/04).
- [ ] Copy is specific: buttons name the outcome, errors say what to do (FE-CRAFT-07).
- [ ] No untrusted HTML rendered without sanitization; no secrets in the bundle (FE-SEC-02/03).
- [ ] `node harness/bin/harness.mjs verify` exit 0.
