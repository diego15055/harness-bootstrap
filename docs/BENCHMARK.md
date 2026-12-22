# Benchmark: the same app, with and without the harness

> **One pair of runs.** This is an observation, not a measurement of effect. Two runs of the same
> setup can differ as much as the numbers below.

## In short

- **Behavior was the same.** Both deliveries passed every hidden acceptance test.
- **The code was not.** With the harness the backend came out layered, with smaller files and more than
  twice as many tests.
- **A blind reviewer preferred the harness version**, in both orders ([below](#blind-review)). It was
  worse on one thing: it computes the refund preview in the browser, and the server does not check it.
- **Test strength was about equal.** The mutation score was slightly higher *without* the harness.
- **The harness cost more:** 2.3× the money and 1.9× the time, setup included.
- **Running it turned up three defects in the harness** ([below](#what-went-wrong-with-the-harness)).

## How it was run

| | |
| --- | --- |
| Task | A room-booking system for several companies: TypeScript API, React web app, SQLite. A second session then added recurring bookings and changed the cancellation rule. |
| Arms | Same prompts for both. The harness arm had one extra session first, in which this skill set up the harness for the empty project. |
| Model | `claude-sonnet-5-6`, high effort, headless Claude Code 2.1.354, Node 24 |
| Harness version | commit `3141b8a`, from [pull request 1](https://github.com/diego15055/harness-bootstrap/pull/1), not yet in `main` when this ran |
| Isolation | No user settings, memory, plugins or instruction files; writes limited to the project folder; each session started with no history |
| Date | December 2026 |

The interface text is in Portuguese because the task asked for it.

## Was the harness really on, and really off?

Each session transcript and each delivered folder was checked after the run.

| Seen in the run | Without | With: build | With: second session |
| --- | --- | --- | --- |
| Harness skills available to the agent | 0 | 6 | 6 |
| Harness hooks run before / after a tool | 0 / 0 | 136 / 97 | 109 / 68 |
| Session start / stop hooks | 0 / 0 | 1 / 1 | 1 / 1 |
| Policy refusals from the harness | 0 | 5 | 2 |
| Harness engine runs | 0 | 9 | 9 |
| Harness files in the delivery | none | `AGENTS.md`, `CLAUDE.md`, `harness/`, `.agents/`, `.claude/`, `.githooks/`, `.github/` | same |
| `core.hooksPath` | unset | `.githooks` | `.githooks` |

As a control, the check for the arm without the harness was also applied to the harness transcripts.
It failed, as it should: skills available, hooks run, harness text read.

## Results

### Behavior

Black-box tests that neither agent could see, run against the API.

| Hidden acceptance tests | Without | With |
| --- | --- | --- |
| First session | 33 / 33 | 33 / 33 |
| After the change | 39 / 39 | 39 / 39 |

### Code, after the second session

| | Without | With |
| --- | --- | --- |
| Source files | 29 | 48 |
| Source lines | 1995 | 2493 |
| Largest file (lines) | 215 | 154 |
| 90th percentile function length | 26 | 21 |
| Longest function (lines) | 191 | 140 |
| Highest cyclomatic complexity | 21 | 19 |
| Duplicated code | 2.0% | 0.6% |
| Non-null assertions (`!`) | 8 | 0 |
| Type casts | 21 | 24 |
| `any` types / type errors | 0 / 0 | 0 / 0 |
| `console.log` left in code | 2 | 0 |
| Known vulnerabilities (`npm audit`) | 0 | 0 |
| Runtime / development dependencies | 5 / 9 | 5 / 11 |

### Tests written by the agents

| | Without | With |
| --- | --- | --- |
| Test files / lines | 3 / 453 | 16 / 1150 |
| Tests, all passing | 30 | 70 |
| Mutation score (30 planted faults) | 80% (24) | 77% (23) |

The harness asks for layers and tests, so counting files and tests partly measures obedience. The
outcome measures are the hidden tests and the mutation score, and neither shows an advantage here.

### Interface

An automated check of 18 screens per arm (desktop and mobile) found nothing in either: no low-contrast
text, unlabeled field, unnamed control, target under 24 px, horizontal overflow or console error.
That is a floor, not a usability test.

### Blind review

A different model, `claude-opus-5-5`, read both deliveries as "A" and "B", then did it again with the
order swapped. Its copy had no harness files, Markdown or rule IDs.

| Score 0 to 10, first / second review | Without | With |
| --- | --- | --- |
| Architecture | 6 / 6 | 9 / 9 |
| Clean code | 8 / 8 | 8 / 8 |
| Correctness | 9 / 9 | 9 / 8 |
| Security | 7 / 8 | 9 / 9 |
| Tests | 7 / 8 | 9 / 9 |
| Frontend code | 8 / 8 | 9 / 8 |
| Interface | 8 / 8 | 7 / 7 |
| **Preferred** | 0 of 2 | **2 of 2** |

The reviewer's main reasons were the pure domain layer, authorization that denies by default, tenant
checks enforced by the database schema, stricter sessions and input validation, and tests more likely
to catch a real regression.

It also found the harness version **worse** in one place, which the code confirms. Without the harness,
the cancel dialog shows a refund computed by the server, and the server refuses to cancel if that
amount no longer holds. With the harness, the web app repeats the refund policy using the device clock,
and the server cancels whatever the amount turns out to be. The reviewer also rated the interface
without the harness a little clearer: day stepper, colored busy slots, tabs and revenue bars.

### Cost and time

| | Without | With |
| --- | --- | --- |
| Harness setup | none | 5.4 min · US$ 1.74 |
| First session | 8.3 min · US$ 1.43 | 13.8 min · US$ 2.94 |
| Second session | 6.2 min · US$ 1.41 | 8.8 min · US$ 1.84 |
| **Total** | **14.5 min · US$ 2.84** | **28.0 min · US$ 6.52** |
| Turns | 161 | 332 |

Without counting the setup, the harness arm cost 1.7× and took 1.6× as long.

## Backend structure

<table>
<tr><th>Without the harness</th><th>With the harness</th></tr>
<tr valign="top"><td>

```text
api/src/
  app.ts  server.ts  auth.ts
  db.ts  http.ts  passwords.ts
  pricing.ts  time.ts
  seed.ts  seed-data.ts
  routes/
    auth.ts
    bookings.ts   234 lines
    reports.ts
    rooms.ts
api/test/         2 files
```

</td><td>

```text
api/src/
  domain/          booking  errors
                   money  time
  application/     auth  bookings  ports
                   reports  rooms
  infrastructure/  database  security
                   booking-store  room-store
                   identity-stores  stores
  api/             server  routes  schemas
                   problems  rate-limit
  app.ts  main.ts  seed.ts  seed-data.ts
api/migrations/
api/test/          11 test files
```

</td></tr>
</table>

Without the harness, price and refund rules are still pure functions in their own file, but the route files
hold the SQL, the authorization and the transactions. With it, the use cases depend on interfaces
(`ports.ts`), the database code implements them, and nothing in the inner layers imports it.

### The same rule in both

Cancelling a booking, without the harness (`routes/bookings.ts`):

```ts
function quoteCancellation(db: Db, user: SessionUser, id: number, time: number) {
  const booking = db
    .prepare(
      `SELECT b.user_id AS userId, b.starts_at AS startsAt, b.price_cents AS priceCents, b.status
       FROM bookings b JOIN rooms r ON r.id = b.room_id
       WHERE b.id = ? AND r.company_id = ?`,
    )
    .get(id, user.companyId) as unknown as
    | Pick<BookingRow, 'userId' | 'startsAt' | 'priceCents' | 'status'>
    | undefined;
  if (!booking || (booking.userId !== user.id && user.role !== 'admin')) {
    throw new HttpError(404, NOT_FOUND);
  }
  if (booking.userId !== user.id) {
    throw new HttpError(403, 'Só quem fez a reserva pode cancelá-la.');
  }
  if (booking.status === 'cancelled') {
    throw new HttpError(409, 'Essa reserva já foi cancelada.');
  }
  if (time >= booking.startsAt) {
    throw new HttpError(409, 'Não é possível cancelar depois do início.');
  }
  const percent = refundPercent(booking.startsAt, time);
  return { percent, refundCents: refundFor(booking.priceCents, percent) };
}
```

With the harness, the use case (`application/bookings.ts`) and the rule (`domain/booking.ts`):

```ts
cancel(actor: Actor, id: string): { id: string; refundCents: number } {
  return stores.transaction(() => {
    const booking = stores.bookings.find(actor.companyId, id);
    if (!booking || booking.userId !== actor.userId) throw notFound("booking");
    const current = now();
    const refundCents = cancellationRefund(booking, current);
    stores.bookings.cancel(actor.companyId, id, refundCents, current);
    return { id, refundCents };
  });
},
```

```ts
export function cancellationRefund(
  booking: { status: BookingStatus; startsAt: number; priceCents: number },
  now: number,
): number {
  if (booking.status !== "confirmed") {
    throw new DomainError("conflict", "ALREADY_CANCELLED", "Esta reserva já foi cancelada.");
  }
  if (now >= booking.startsAt) {
    throw new DomainError("conflict", "ALREADY_STARTED", "Não é possível cancelar depois do início.");
  }
  const notice = booking.startsAt - now;
  if (notice >= FULL_REFUND_NOTICE_MS) return booking.priceCents;
  return notice >= HALF_REFUND_NOTICE_MS ? divideHalfEven(booking.priceCents, 2) : 0;
}
```

## Screens

Left: without the harness. Right: with it.

**Room schedule**

![Room schedule, desktop](benchmark/04-sala-horarios-desktop.png)

<img src="benchmark/04-sala-horarios-mobile.png" alt="Room schedule, mobile" width="640">

**Cancelling, with the refund shown first**

![Cancel dialog, desktop](benchmark/06-cancelamento-desktop.png)

**My bookings and room administration**

<img src="benchmark/05-minhas-reservas-mobile.png" alt="My bookings, mobile" width="640">

<img src="benchmark/08-admin-salas-mobile.png" alt="Room administration, mobile" width="640">

**Revenue report**

![Revenue report, desktop](benchmark/09-admin-receita-desktop.png)

<details>
<summary>All other screens</summary>

![Sign in, desktop](benchmark/01-login-desktop.png)
<img src="benchmark/01-login-mobile.png" alt="Sign in, mobile" width="640">

![Wrong password, desktop](benchmark/02-login-erro-desktop.png)
<img src="benchmark/02-login-erro-mobile.png" alt="Wrong password, mobile" width="640">

![Rooms, desktop](benchmark/03-salas-desktop.png)
<img src="benchmark/03-salas-mobile.png" alt="Rooms, mobile" width="640">

![My bookings, desktop](benchmark/05-minhas-reservas-desktop.png)
<img src="benchmark/06-cancelamento-mobile.png" alt="Cancel dialog, mobile" width="640">

![Member opening an admin page, desktop](benchmark/07-membro-em-area-admin-desktop.png)
<img src="benchmark/07-membro-em-area-admin-mobile.png" alt="Member opening an admin page, mobile" width="640">

![Room administration, desktop](benchmark/08-admin-salas-desktop.png)
<img src="benchmark/09-admin-receita-mobile.png" alt="Revenue report, mobile" width="640">

</details>

## What went wrong with the harness

Found while running this benchmark, at commit `3141b8a`:

1. **The hook can crash on a string in an inline script.** A Markdown link inside a Python string was
   read as a file glob, building the pattern threw `Range out of order in character class`, and the
   hook refused the command. Minimal case: `python3 -c 's = "[z-a]."'`.
2. **A redirect makes `npm install` look like a new dependency.** `npm install` is allowed, but
   `npm install 2>&1` asks for approval, and so does `pnpm install 2>&1`.
3. **`detect.mjs --format plan` writes `"mode": "brownfield"` for an empty folder.**

A headless run has nobody to approve, so every `ask` becomes a refusal. The seven refusals from the
harness were: 1 from defect 1, 1 from defect 2, 2 caused by the benchmark itself (hooks ran without
`TMPDIR`), and 3 cautious or intended ones (a loop variable, an inline script whose text holds a glob,
and a new decision record, which needs approval).

## Limits

- One pair of runs, one model, one task.
- The reviewer is a Claude model judging Claude's work, and its scores are opinions.
- A small new project in two sessions is not the case a harness is built for. Nothing here measures
  lost context over many sessions.
- Claude Code asked for its own approvals in both arms (10 refusals with the harness, 8 without).
- Screens were captured in a headless browser with an `en-US` locale, so native date fields show
  that format.
- Two earlier attempts were thrown away because of the benchmark: global instructions reached both
  arms in one, and a sandbox rule stopped agents from rereading their own output in the other.
- After the run, only the evaluation was corrected (screen capture, review copies, one test that
  depends on the time of day, one false alarm in the arm check). Delivered code was never edited.
