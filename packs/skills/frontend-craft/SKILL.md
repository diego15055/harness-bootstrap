---
name: frontend-craft
description: >-
  This project's UI direction and the procedure for building screens and components that look
  intentional, stay accessible and reuse the design system: tokens, kit inventory, states,
  accessibility, performance and an anti-slop checklist. Use before creating or changing any UI
  component, screen, style, theme, copy or design token in {{project.name}}.
---

# Frontend craft — {{project.name}}

The enforceable invariants are the `FE-*` rules returned by `rules-for`. This skill records the
project's decisions and the procedure. Precedence: company design system and brand guidelines →
the direction ADR and tokens → installed design skills → this file's defaults. A conflict with a
MUST rule becomes a recorded ADR deviation, never a silent override.

## 1. Load before UI work

{{ux.loadBefore}}

## 2. Direction

{{ux.direction}}

Full decision, palette, type and motion policy: {{ux.adr}}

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

1. `node harness/bin/harness.mjs rules-for <files>`.
2. Start from the user's task, not the layout: what must they see first, decide, and do next?
   One primary action per view.
3. Compose from the kit; group with whitespace and headings before reaching for cards.
4. Use realistic domain fixtures: plausible names, values, long strings, empty and zero cases —
   never lorem ipsum, "John Doe" or round fake numbers (FE-CRAFT-03).
5. Implement **all four states** for every data view: loading (skeleton that reserves space),
   empty (explains and offers the next action), error (says what happened and how to recover),
   and pending mutation (disabled double-submit, optimistic update that rolls back) (FE-UX-01/02).
6. Forms: labels always visible, validate after interaction, keep input on error, errors linked
   to fields (FE-UX-04, FE-A11Y-01).
7. Destructive actions: confirmation naming the object, or undo (FE-UX-03).
8. Format dates, times, numbers and currency with the user's locale and an explicit time zone;
   `tabular-nums` and right alignment for numeric columns (FE-I18N-01, FE-CRAFT-05).

## 6. Anti-slop checklist

{{ux.antiSlop}}

## 7. Done checklist

- [ ] Only semantic tokens; no literals added (search the diff for `#`, `px`, `rgb(`).
- [ ] Four states implemented and visible in a story, test or screenshot.
- [ ] Keyboard: every action reachable, visible focus, logical order, no traps (FE-A11Y-02).
- [ ] Every control has an accessible name; status changes announced (FE-A11Y-01/06).
- [ ] Contrast test green in every theme (FE-A11Y-03); targets ≥ 24×24 CSS px (FE-A11Y-04).
- [ ] Reduced motion respected; motion only for state change and continuity (FE-A11Y-05).
- [ ] Reflows at 320 CSS px without horizontal scrolling on public surfaces (FE-UX-05).
- [ ] Images sized and lazy below the fold; nothing shifts layout (FE-PERF-03/04).
- [ ] Copy is specific: buttons name the outcome, errors say what to do (FE-CRAFT-07).
- [ ] No untrusted HTML rendered without sanitization; no secrets in the bundle (FE-SEC-02/03).
- [ ] `node harness/bin/harness.mjs verify --fast` exit 0.
