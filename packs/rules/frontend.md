# Frontend, UI craft and accessibility

Rules for user-facing clients — web, mobile and desktop UI: component reuse, visual craft, UX states, WCAG 2.2 AA accessibility, web performance and client-side security. Activated for `web-frontend`, `mobile-app` and `desktop-app` components; web-only rules activate for `web-frontend` (and `desktop-app` where the UI runs in a webview). The chosen visual direction lives in the project's `frontend-craft` skill and its ADR.

## Component system

### FE-UI-01 · MUST · Reuse the installed component system; never reinstall, fork or add a rival
- scope: @ui
- verify: lint:eslint, skill:frontend-craft, review
- tier: mvp
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: ui, design-system, reuse

Before writing any primitive (button, input, dialog, table, toast, sheet), find it in the existing kit (`components/ui/`, the design-system package, the Compose/SwiftUI/Flutter theme) and import it. Extend through variants, props, slots or composition. Never re-run a generator to re-add an existing component, copy its source into a feature folder, or add a second UI library for one widget. Enforce with a dependency allowlist plus `no-restricted-imports` (or the platform linter's equivalent). Exception: a migration approved by ADR, executed incrementally with the old kit frozen.

### FE-UI-02 · MUST · Design tokens are the only source of color, spacing, type, radius, elevation and motion
- scope: @ui
- verify: lint:stylelint, skill:frontend-craft, review
- refs: W3C Design Tokens Community Group — Design Tokens Format Module
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: tokens, theming

Components reference semantic tokens (`color.bg.surface`, `color.fg.muted`, `space.4`, `radius.md`), never raw values. Define tokens once (DTCG JSON, CSS custom properties, Tailwind theme, Compose `MaterialTheme`, SwiftUI asset catalog, Flutter `ThemeData`) and generate platform outputs from that source. Ban literals in feature code: stylelint `color-no-hex` and `declaration-strict-value`, `tailwindcss/no-arbitrary-value`, detekt/SwiftLint custom rules. Light and dark themes are token sets with the same names, not ad-hoc overrides. Exception: illustration assets and third-party embeds, isolated in their own files.

### FE-UI-03 · SHOULD · Keep one small shared UI kit for repeated page patterns
- scope: @ui
- verify: skill:frontend-craft, review
- tier: critical
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: ui-kit, consistency

Page-level patterns live in the kit, not per screen: `PageHeader`, `EmptyState`, `ErrorState`, `StatusBadge`, `DataTable`, `FormField`, `ConfirmDialog`, `MetricCard`. A pattern used on a second screen moves into the kit before a third copy appears. Kit components are domain-agnostic, documented and few — extend an existing one rather than adding a near-duplicate. Screens compose kit parts; no screen invents its own header, gutter or empty state. Exception: one-off marketing or campaign pages, kept in a separate folder.

### FE-UI-04 · MUST · The UI kit never imports feature or domain code
- scope: @ui
- verify: guard:layers, review
- tier: critical
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: ui-kit, layering

Dependency direction is `features → kit → tokens`, never the reverse. Kit components receive data and callbacks through props/parameters; they do not fetch, read global stores, call APIs, or import from `features/`, `domain/`, `pages/` or `app/`. Declare the kit and feature folders as `layers` in `harness/config.json` so the `layers` guard enforces the direction. Exception: none — keep the domain-aware piece in the feature and pass it into the kit component as a slot or child.

### FE-UI-05 · SHOULD · Every kit component is cataloged with its states and covered by visual regression
- scope: @ui
- verify: test:**/*.stories.*, ci:visual-regression, review
- tier: critical
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: ui-kit, visual-regression

Each kit component has catalog entries (Storybook, Ladle, Histoire, Compose `@Preview`, SwiftUI previews, Widgetbook) for default, focus, disabled, loading, error, long text, RTL and dark theme. CI snapshots them (Playwright, Chromatic, Paparazzi, swift-snapshot-testing) and fails on unreviewed visual diffs; accepted diffs are approved in the PR. Exception: purely structural wrappers with no visual output.

## Visual craft

### FE-CRAFT-01 · MUST · Every screen carries the product's own visual concept, not a template's
- scope: @ui
- verify: skill:frontend-craft, review
- tier: mvp
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: craft, identity

Build from the concept in `frontend-craft`: with the logo covered, a screenshot should still show its palette, type, layout idea and signature. Before coding a screen, write one line on how the concept appears in it. Then ask whether the result would fit any other product, and rework what would. The usual tells: cream with a serif and terracotta, near-black with one neon accent, purple gradients, rows of identical rounded cards, icons in colored circles, emoji as icons. Each is fine when the brand or the subject asks for it. No concept recorded yet: agree on one before the first screen. Exception: a product that already has a design system follows it.

### FE-CRAFT-02 · MUST · Color does a job: identity, emphasis or state readable at a glance
- scope: @ui
- verify: skill:frontend-craft, review
- refs: WCAG 2.2 SC 1.4.1
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: craft, color

Give the identity color room: it may own a header, a panel or a whole state, not only a button. States that people compare — paid or overdue, mine or someone else's, waiting or done — differ by fill or shape and can be told apart without reading labels. One hue keeps one meaning across the product; danger stays reserved for risk. Color never carries meaning alone: add text, an icon or a pattern. Neutrals carry long text. Exception: data visualizations use their own categorical or sequential palette, defined in tokens and tested for contrast.

### FE-CRAFT-03 · MUST · Screens show real domain content, not template filler
- scope: @ui
- verify: skill:frontend-craft, review
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: craft, content

No "hero + tagline + three icon cards" layouts, no lorem ipsum, "John Doe", "Acme" or round fake numbers in shipped screens or demos. Show the product's real artifacts: actual workflows, realistic records, plausible values and edge cases (long names, zero, very large numbers, missing optional fields). Keep realistic fixtures in one place (factories, seed data, `fixtures/`) and reuse them in catalogs, tests and previews. Exception: prototypes may use placeholders only if they are visibly labeled as such.

### FE-CRAFT-04 · MUST · Typography follows a defined scale with a visible hierarchy
- scope: @ui
- verify: lint:stylelint, skill:frontend-craft, review
- refs: WCAG 2.2 SC 1.4.12
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: craft, typography

Type comes from the token scale: a few sizes with clear steps, at most two families (plus mono where needed). In a screenshot shrunk to a third, the most important thing on the screen — a price, a time, a name, a title — still stands out by size or weight; if everything is medium, the scale is too flat. Body text stays 14–18 px (inputs ≥ 16 px on mobile web to avoid zoom), prose lines 45–75 characters, no all-caps paragraphs. Layouts survive WCAG text-spacing overrides without clipping. Exception: marketing display type, still drawn from tokens.

### FE-CRAFT-05 · MUST · Numbers, prices, times and table figures use tabular numerals
- scope: @ui
- verify: skill:frontend-craft, review
- refs: CSS Fonts Module Level 4 (font-variant-numeric)
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: craft, typography, numbers

Any figure that is compared, aligned or updates in place — prices, totals, quantities, durations, timestamps, counters, KPIs, table columns — renders with tabular numerals: `font-variant-numeric: tabular-nums` (Tailwind `tabular-nums`), SwiftUI `.monospacedDigit()`, Compose `fontFeatureSettings = "tnum"`, Flutter `FontFeature.tabularFigures()`. Right-align numeric columns and align decimals; format units and currency per locale (FE-I18N-01). Exception: numbers inside running prose.

### FE-CRAFT-06 · SHOULD · Spacing follows one rhythm from the token scale
- scope: @ui
- verify: lint:stylelint, review
- tier: critical
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: craft, spacing

All margins, paddings and gaps come from the spacing scale (4 or 8 px base). Related elements sit closer than unrelated ones; section spacing is a consistent multiple of item spacing; every screen shares the same page gutters and content max-widths. No magic numbers (`13px`, `mt-[7px]`). Exception: 1–2 px optical adjustments for icons or text baselines, commented at the call site.

### FE-CRAFT-07 · SHOULD · Interface copy is specific, consistent and actionable
- scope: @ui
- verify: skill:frontend-craft, review
- refs: WCAG 2.2 SC 2.4.6; WCAG 2.2 SC 3.3.3
- tier: critical
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: craft, copy

Buttons name the outcome ("Create invoice", not "Submit" or "OK"); links describe their destination (never "click here"); one term per concept across the product, kept in a glossary under `docs/`. Errors say what happened, why if known, and what to do next — never "Something went wrong" alone. Empty states explain the value and offer the first action. Sentence case; no exclamation marks in system messages. Exception: legally mandated wording.

## UX states and flows

### FE-UX-01 · MUST · Every data view handles loading, empty, error and mutation states
- scope: @ui
- verify: skill:frontend-craft, test:**/*.test.*, review
- refs: WCAG 2.2 SC 4.1.3
- tier: mvp
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: ux, states

Any view backed by remote or async data renders four explicit states: loading (skeleton in the final layout, or a spinner after ~300 ms), empty (why it is empty plus the primary next action), error (safe message plus retry, with distinct handling for offline, 401 re-authentication, 403 no-access and 404 not-found) and mutation in progress (trigger pending, outcome announced). Component tests render each state. Exception: purely static content.

### FE-UX-02 · MUST · Mutations are pending-safe; optimistic updates reconcile or roll back
- scope: @ui
- verify: test:**/*.test.*, review
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: ux, mutations, optimistic

While a mutation is in flight its trigger is disabled or shows pending, and double submission is impossible (send an idempotency key for create and payment actions). Optimistic updates apply locally, then reconcile with the server response — replace with canonical data and invalidate dependent queries — and roll back with a specific, visible error on failure. The UI never keeps showing state the server rejected. Exception: none.

### FE-UX-03 · MUST · Destructive actions require an accessible confirmation or offer undo
- scope: @ui
- verify: lint:eslint, test:**/*.test.*, review
- refs: WAI-ARIA Authoring Practices Guide — Alert and Message Dialogs Pattern; WCAG 2.2 SC 3.3.4
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: ux, destructive, dialogs

Delete, revoke, cancel-subscription, bulk and irreversible actions use an accessible confirm dialog (`role="alertdialog"`, focus contained, initial focus on the least destructive option, Escape cancels, text names the object and the consequence) or an undo window for soft deletes. Very high-impact actions (delete a workspace) require typing the object's name. Never `window.confirm`/`alert` (ESLint `no-alert`). Exception: actions fully reversible through a visible undo may skip the dialog.

### FE-UX-04 · MUST · Forms validate after interaction and never lose the user's input
- scope: @ui
- verify: test:**/*.test.*, review
- refs: WCAG 2.2 SC 3.3.1; WCAG 2.2 SC 3.3.3; WCAG 2.2 SC 3.3.7
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: ux, forms, validation

Validate on blur or submit, not on the first keystroke (`:user-invalid`, touched state); once a field is in error, re-validate live. Errors appear inline next to the field, linked via `aria-describedby`, and the first invalid field receives focus on submit. Server validation errors map back to fields. Never clear entered data on error or ask again for information given earlier in the flow. Set `type`, `inputmode`, `autocomplete` and `enterkeyhint` (or platform keyboard types and autofill hints). One shared schema validates client and server. Exception: none.

### FE-UX-05 · MUST · Public web surfaces are mobile-first and reflow from 320 CSS px
- scope: @web-frontend
- verify: ci:e2e, review
- refs: WCAG 2.2 SC 1.4.10; WCAG 2.2 SC 1.4.4
- tier: commercial
- when: archetype:web-frontend
- tags: ux, responsive, mobile-first

Build the smallest viewport first; layouts work from 320 CSS px wide without horizontal scrolling or clipped content, and at 200% zoom. Primary actions sit within thumb reach on mobile (sticky bottom bar for checkout or booking flows); multi-step flows show progress with `aria-current="step"`. Authenticated apps: sidebar on desktop, bottom navigation or drawer with the 4–5 top destinations on mobile. The E2E suite runs at one mobile and one desktop viewport. Exception: internal tools with a documented desktop-only support policy.

### FE-UX-06 · SHOULD · Shareable view state lives in the URL
- scope: @web-frontend
- verify: ci:e2e, review
- tier: critical
- when: archetype:web-frontend
- tags: ux, routing, deep-links

Filters, search, sort, pagination, the selected tab and the open entity are encoded in the URL path or query, so reload, back/forward, deep links and sharing reproduce the view. Parse and validate URL parameters as untrusted input with defaults for invalid values. Never put secrets or personal data in URLs; use opaque IDs. Ephemeral UI state (hover, unsaved drafts) stays local. Exception: flows where URL state would leak sensitive context, documented in the feature.

### FE-UX-07 · MUST · Look at the rendered screen, on a phone and a desktop size, before calling it done
- scope: @ui
- verify: hook:stop, skill:frontend-craft, review
- tier: mvp
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: ux, visual-check

Tests cannot tell that a screen is ugly, cramped, empty or confusing. Run the app with realistic data, take pictures with `node harness/bin/harness.mjs look <local url> <routes>` (or `look record <images>` for a simulator or another tool), open every one, fix what you see, and close with `look done --notes`. Include the states that matter: empty, full, error, long names. `verify` fails while a changed screen was not seen. Exception: nowhere to render it — `look skip --reason`, and tell the user the screens were not seen.

## Accessibility (WCAG 2.2 AA)

### FE-A11Y-01 · MUST · Every control and field has an accessible name and a visible label
- scope: @ui
- verify: lint:eslint-plugin-jsx-a11y, ci:a11y, review
- refs: WCAG 2.2 SC 1.3.1; WCAG 2.2 SC 2.5.3; WCAG 2.2 SC 3.3.2; WCAG 2.2 SC 4.1.2
- tier: mvp
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: a11y, labels

Inputs have a persistent visible label tied to the field (`<label for>`; a placeholder is not a label). Icon-only buttons have an accessible name (`aria-label`, `accessibilityLabel`, `contentDescription`) that contains any visible text. Images carry meaningful `alt`, or `alt=""` when decorative. Prefer native elements (`button`, `a`, `select`) over `div` with handlers; custom widgets follow WAI-ARIA APG roles and states. Lint with `eslint-plugin-jsx-a11y` (or `eslint-plugin-vuejs-accessibility`, angular-eslint template rules, Android Lint) and run axe-core or platform audits in tests. Exception: none.

### FE-A11Y-02 · MUST · Everything works by keyboard with a visible, unobscured focus indicator
- scope: @ui
- verify: ci:a11y, test:**/*.test.*, review
- refs: WCAG 2.2 SC 2.1.1; WCAG 2.2 SC 2.1.2; WCAG 2.2 SC 2.4.3; WCAG 2.2 SC 2.4.7; WCAG 2.2 SC 2.4.11
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: a11y, keyboard, focus

Every interactive element is reachable and operable by keyboard (and by switch control and screen reader on mobile) in a logical order, with no keyboard traps. Never remove outlines without a `:focus-visible` replacement of at least 3:1 contrast. Sticky headers, banners and toasts must not cover the focused element. Dialogs contain focus, close on Escape and return focus to their trigger; route changes move focus to the new page heading. Web pages offer a skip link to the main content. Exception: none.

### FE-A11Y-03 · MUST · Contrast meets AA in every theme, enforced by a token test
- scope: @ui
- verify: test:**/*contrast*, ci:a11y, review
- refs: WCAG 2.2 SC 1.4.3; WCAG 2.2 SC 1.4.11
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: a11y, contrast, theming

Text has at least 4.5:1 contrast (3:1 for large text); icons, input borders, focus rings and chart marks needed to understand content have at least 3:1 against adjacent colors — in light, dark and high-contrast themes alike. A unit test iterates every foreground/background token pair of each theme and asserts its ratio, so palette changes cannot regress silently. Disabled controls are exempt from the ratio but must still look disabled. Exception: logos and purely decorative elements.

### FE-A11Y-04 · MUST · Pointer targets meet minimum size and spacing
- scope: @ui
- verify: ci:a11y, review
- refs: WCAG 2.2 SC 2.5.8; Apple Human Interface Guidelines; Material Design 3
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: a11y, touch, target-size

Web: interactive targets are at least 24×24 CSS px, or spaced so a 24 px circle centered on each does not overlap another target (axe `target-size`). Native mobile: at least 44×44 pt on iOS and 48×48 dp on Android; enlarge hit areas with padding rather than visual size. Destructive and primary actions are never adjacent without separation. Exception: inline links within text and targets whose size is set by the user agent.

### FE-A11Y-05 · MUST · Motion respects user preferences and can be paused
- scope: @ui
- verify: skill:frontend-craft, review
- refs: WCAG 2.2 SC 2.2.2; WCAG 2.2 SC 2.3.1; WCAG 2.2 SC 2.3.3
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: a11y, motion

Gate non-essential animation (parallax, large transitions, auto-scroll) behind `prefers-reduced-motion: no-preference`, and honor iOS Reduce Motion and Android "Remove animations". Auto-moving content that lasts more than 5 s has pause/stop controls. Nothing flashes more than three times per second. Motion confirms state changes (150–300 ms, ease-out) and never delays task completion. Exception: essential motion such as progress indicators, kept minimal.

### FE-A11Y-06 · MUST · Structure and status changes are exposed to assistive technology
- scope: @ui
- verify: lint:eslint-plugin-jsx-a11y, ci:a11y, review
- refs: WCAG 2.2 SC 1.3.1; WCAG 2.2 SC 2.4.2; WCAG 2.2 SC 3.1.1; WCAG 2.2 SC 4.1.3
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: a11y, semantics, live-regions

Each page or screen has a unique title, one top-level heading, ordered heading levels and landmarks (`header`, `nav`, `main`, `footer`); `<html lang>` is set, with `lang` on passages in other languages. Async outcomes — saved, failed, result counts, toasts — are announced without moving focus (`role="status"`/`aria-live`, Android/Compose live regions, `UIAccessibility.post` on iOS). Data tables use header cells with `scope`; lists use list semantics. Exception: none.

### FE-A11Y-07 · MUST · Sign-in and verification never depend on memory tests or blocked paste
- scope: @ui
- verify: test:**/*.test.*, review
- refs: WCAG 2.2 SC 3.3.8; WCAG 2.2 SC 1.3.5
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: a11y, auth, forms

Login, sign-up, MFA and checkout fields allow paste and password-manager autofill (`autocomplete="username"`, `current-password`, `new-password`, `one-time-code`; platform autofill hints). Never block paste or split one-time codes into boxes that break paste. Offer a non-cognitive path (passkeys, magic link, emailed or SMS code) and a show-password toggle. No transcribe-the-characters puzzles without an alternative. Exception: object-recognition challenges, which WCAG allows, still need an accessible alternative.

### FE-A11Y-08 · SHOULD · Accessibility is tested automatically in CI and manually before major releases
- scope: @ui
- verify: ci:a11y, review
- refs: WCAG 2.2; W3C WCAG-EM 1.0; EN 301 549
- tier: critical
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: a11y, audit

CI runs axe-core (Playwright, Cypress, jest-axe) or platform audits (XCUITest `performAccessibilityAudit`, Android Accessibility Test Framework checks in Espresso) on key screens and fails on serious or critical violations. Before each major release, critical journeys get a manual pass: keyboard only, a screen reader (NVDA or JAWS, VoiceOver, TalkBack), 200% zoom and dark/high-contrast themes. Publish an accessibility conformance report (VPAT/ACR) when selling to the public sector or into the EU. Exception: none.

## Web performance

### FE-PERF-01 · MUST · Core Web Vitals stay within budget at the 75th percentile
- scope: @web-frontend
- verify: ci:lighthouse, review
- refs: web.dev — Web Vitals; web.dev — Interaction to Next Paint (INP)
- tier: commercial
- when: archetype:web-frontend
- tags: perf, web-vitals

Budgets at p75, mobile and desktop separately: LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1. Lab checks (Lighthouse CI or equivalent with budgets) run on key routes in CI and fail on regression. Keep the main thread free: split long tasks over 50 ms (`scheduler.yield()`, chunking), virtualize or paginate lists beyond ~100 rows, debounce expensive handlers, move heavy work to web workers. Exception: authenticated internal tools may relax LCP/INP budgets in an ADR; CLS is never relaxed.

### FE-PERF-02 · MUST · JavaScript and CSS have per-route size budgets enforced in CI
- scope: @web-frontend, @deps
- verify: ci:bundle-size, review
- refs: web.dev — Performance budgets 101
- tier: critical
- when: archetype:web-frontend
- tags: perf, bundle

Each route or entry point has a compressed JS and CSS budget enforced by size-limit, bundlewatch or the bundler's budget feature; CI fails on overrun. Split by route; lazy-load heavy, below-the-fold or rarely used features; import only what is used. PRs that add a client dependency state its compressed size impact. Third-party scripts are inventoried with an owner and loaded `async`/`defer` or after interaction. Exception: none — raise a budget explicitly in a reviewed change.

### FE-PERF-03 · MUST · Images and media are sized, optimized and lazy below the fold
- scope: @web-frontend
- verify: ci:lighthouse, lint:eslint, review
- refs: web.dev — Optimize Largest Contentful Paint; web.dev — Optimize Cumulative Layout Shift
- tier: critical
- when: archetype:web-frontend
- tags: perf, images

Every `img`, `video` and `iframe` declares `width`/`height` or `aspect-ratio`. Serve AVIF/WebP with responsive `srcset`/`sizes`; never ship originals. Below-the-fold media uses `loading="lazy"`; the LCP image is never lazy and gets `fetchpriority="high"` (plus preload if discovered late). Use the framework's image component where one exists (`next/image`, `NuxtImg`, Angular `NgOptimizedImage`). Exception: inline SVG icons from the icon set.

### FE-PERF-04 · MUST · Async content reserves its space; nothing shifts the layout
- scope: @web-frontend
- verify: ci:lighthouse, review
- refs: web.dev — Optimize Cumulative Layout Shift
- tier: critical
- when: archetype:web-frontend
- tags: perf, cls, skeletons

Skeletons match the final content's dimensions; banners, embeds, ads, toasts and consent bars reserve space or overlay without pushing content. Web fonts use `font-display: swap` or `optional` with metric-matched fallbacks (`size-adjust`, framework font optimization), and are self-hosted so builds never depend on external font networks. Animate only `transform` and `opacity`. Exception: content inserted in direct response to user input within 500 ms.

### FE-PERF-05 · SHOULD · Real-user monitoring tracks Web Vitals per release and alerts on regressions
- scope: @web-frontend
- verify: review
- refs: web.dev — Web Vitals
- tier: critical
- when: archetype:web-frontend
- tags: perf, rum, observability

Collect field LCP, INP and CLS (the `web-vitals` library or a RUM vendor) tagged with route, device class and release version. Dashboard p75 per route and alert when a release pushes a metric past its budget; fix or roll back before the next release. Respect consent: no RUM identifiers before analytics consent where consent is required. Exception: none.

## Client-side security

### FE-SEC-01 · MUST · Auth tokens never live in web storage
- scope: @web-frontend, @desktop-app
- verify: lint:eslint, skill:security-review, review
- refs: OWASP HTML5 Security Cheat Sheet; CWE-922
- tier: mvp
- when: archetype:web-frontend|archetype:desktop-app
- tags: security, tokens, storage

Access, refresh and ID tokens, session IDs and API keys never go in `localStorage`, `sessionStorage`, IndexedDB or JavaScript-readable cookies — any XSS can read them. Use a BFF/token-handler with `HttpOnly; Secure; SameSite` cookies, or keep short-lived access tokens in memory only. Desktop apps use the OS keychain (Electron `safeStorage`, Tauri keyring/stronghold plugins). Enforce with `no-restricted-globals`/`no-restricted-properties` on web storage outside one reviewed module that stores only non-sensitive preferences. Exception: none.

### FE-SEC-02 · MUST · Client bundles and public env vars contain no secrets
- scope: @ui
- verify: guard:secrets, guard:env-files, review
- refs: CWE-798; CWE-540
- tier: mvp
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: security, secrets, env

Everything shipped to a browser, app binary or desktop package is public. Public-prefixed variables (`NEXT_PUBLIC_`, `VITE_`, `REACT_APP_`, `EXPO_PUBLIC_`, `PUBLIC_`) hold only publishable values: API base URLs, publishable keys, feature flags. Server secrets, signing keys, private API keys and service-account credentials stay server-side; the client calls a backend endpoint instead. If a secret ever shipped, rotate it — deleting it from the code is not enough. Exception: keys designed to be public (payment publishable keys, Firebase web config), restricted by origin or app ID.

### FE-SEC-03 · MUST · Untrusted HTML and URLs are never rendered without sanitization
- scope: @ui
- verify: guard:dangerous-html, test:**/*.test.*, review
- refs: OWASP Cross Site Scripting Prevention Cheat Sheet; CWE-79; W3C Trusted Types
- tier: mvp
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: security, xss

Do not pass user-influenced content to `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `dangerouslySetInnerHTML`, `v-html`, `[innerHTML]`, `bypassSecurityTrust*`, `{@html}` or WebView `loadData`. Render text through the framework's escaping. When rich HTML is required (CMS, Markdown), sanitize at render time with a maintained allowlist sanitizer (DOMPurify, sanitize-html, nh3) and disable raw HTML in Markdown renderers. Validate URL schemes before binding user URLs to `href`/`src` (reject `javascript:` and `data:`). Exception: static, developer-authored HTML constants.

### FE-SEC-04 · MUST · Cross-window and IPC messages validate origin and payload
- scope: @web-frontend, @desktop-app
- verify: skill:security-review, review
- refs: OWASP HTML5 Security Cheat Sheet; CWE-346
- tier: critical
- when: archetype:web-frontend|archetype:desktop-app
- tags: security, postmessage, electron

`message` handlers check `event.origin` against an explicit allowlist with exact comparison (never `"*"`, `indexOf` or `endsWith`) and validate `event.data` with a schema before use; `postMessage` calls name the exact target origin. Electron: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, a preload that exposes a minimal typed API via `contextBridge`, and IPC handlers that validate sender and arguments. Exception: none.

## Internationalization

### FE-I18N-01 · MUST · The UI formats dates, times, numbers and currency with an explicit locale and time zone
- scope: @ui
- verify: guard:naive-time, test:**/*.test.*, review
- refs: ECMA-402; Unicode CLDR; IANA Time Zone Database
- tier: commercial
- when: archetype:web-frontend|archetype:mobile-app|archetype:desktop-app
- tags: i18n, time, locale

Render every date, time, number, percentage and amount through locale-aware formatters (`Intl.DateTimeFormat`, `Intl.NumberFormat`, `Intl.RelativeTimeFormat`, `Intl.PluralRules`; `java.time`/ICU on Android; Foundation format styles on Apple platforms) with the locale and IANA time zone passed explicitly — the user's preference or the resource's zone (`America/Sao_Paulo`), never the device, server or build default. Never hand-build display strings (`d + "/" + m`). Show the zone name or offset when readers in other zones could misread a time. Date-only values (birthdays, due dates) render without zone conversion. Exception: machine-readable values (exports, `datetime` attributes), which use RFC 3339.
