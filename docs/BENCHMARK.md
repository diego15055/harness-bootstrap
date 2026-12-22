# Benchmark: the same app, with and without the harness

> **One pair of runs per round.** This is an observation, not a measurement of effect. Two runs of the
> same setup can differ as much as the numbers below.

## In short

- **Behavior was the same.** Both deliveries passed every hidden acceptance test.
- **A blind reviewer preferred the harness version**, in both orders ([below](#blind-review)).
- **The interface score turned around.** In the first round the harness made the plainer screens (7
  against 8). After the changes that round led to, it scored 8 against 7. [See for yourself](#screens).
- **Test strength was equal.** Both suites caught 23 of 30 planted faults, although the harness arm
  wrote more tests.
- **The harness cost much more:** 4.0× the money and 2.9× the time, setup included. That is worse than
  in the first round (2.3× and 1.9×).
- **One weakness came back.** In both rounds the harness version computed the refund preview in the
  browser, and the version without it asked the server ([below](#what-went-wrong-with-the-harness)).

## Two rounds

| | First round | This round |
| --- | --- | --- |
| Harness version | commit `3141b8a` | `63b2684` plus the React work it was published with |
| What changed in the harness | | A concrete visual concept and a UI kit in the plan, reviewed third-party skills (`frontend-design`, `vercel-react-best-practices`), and a gate that asks the agent to look at the rendered screens |
| Interface, without / with | 8 / **7** | 7 / **8** |
| Preferred by the blind reviewer | with, 2 of 2 | with, 2 of 2 |
| Cost and time, with ÷ without | 2.3× and 1.9× | 4.0× and 2.9× |

The rest of this page is about this round. The first one is kept in
[the earlier version of this page](https://github.com/diego15055/harness-bootstrap/blob/9b0a6a5d1f6ff14e88089aa48eae0da996277026/docs/BENCHMARK.md).

## How it was run

| | |
| --- | --- |
| Task | A room-booking system for several companies: TypeScript API, React web app, SQLite. A second session then added recurring bookings and changed the cancellation rule. |
| Arms | Same prompts for both. The harness arm had one extra session first, in which this skill set up the harness for the empty project. |
| Model | `claude-sonnet-5-6`, high effort, headless Claude Code 2.1.356, Node 24 |
| Browser | The same one for both, with the same instructions to start it. The arm without the harness used it too. |
| Isolation | No user settings, memory, plugins or instruction files; writes limited to the project folder; each session started with no history |
| Date | December 2026 |

The interface text is in Portuguese because the task asked for it.

## Was the harness really on, and really off?

Each session transcript and each delivered folder was checked after the run.

| Seen in the run | Without | With: build | With: second session |
| --- | --- | --- | --- |
| Harness skills available to the agent | 0 | 6 | 6 |
| Harness hooks run before / after a tool | 0 / 0 | 182 / 134 | 245 / 187 |
| Refusals from the harness | 0 | 4 | 1 |
| Harness engine runs | 0 | 19 | 16 |
| Screenshots the agent opened | 7, then 4 | 19 | 76 |
| Harness files in the delivery | none | `AGENTS.md`, `CLAUDE.md`, `harness/`, `.agents/`, `.claude/`, `.githooks/`, `.github/` | same |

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
| Source files | 33 | 50 |
| Source lines | 1732 | 3178 |
| Largest file (lines) | 182 | 213 |
| 90th percentile function length | 29 | 23 |
| Longest function (lines) | 132 | 118 |
| Highest cyclomatic complexity | 14 | 15 |
| Duplicated code | 0.7% | 0.4% |
| Non-null assertions (`!`) | 15 | 0 |
| Type casts | 14 | 18 |
| `any` types / type errors | 0 / 0 | 0 / 0 |
| `console.log` left in code | 2 | 0 |
| Known vulnerabilities (`npm audit`) | 0 | 0 |
| Runtime / development dependencies | 7 / 14 | 7 / 19 |

### Tests written by the agents

| | Without | With |
| --- | --- | --- |
| Test files / lines | 3 / 627 | 17 / 1473 |
| Tests, all passing | 62 | 93 |
| Mutation score (30 planted faults) | 77% (23) | 77% (23) |

The harness asks for layers and tests, so counting files and tests partly measures obedience. The
outcome measures are the hidden tests and the mutation score, and neither shows an advantage here.

### Interface

An automated check of 18 screens per arm (desktop and mobile) found nothing in either: no low-contrast
text, unlabeled field, unnamed control, target under 24 px, horizontal overflow or console error.
That is a floor, not a usability test.

### Blind review

A different model, `claude-opus-5-5`, read both deliveries as "A" and "B", then did it again with the
order swapped. Its copy had no harness files or Markdown, no comment or script naming the harness, and
no rule IDs.

| Score 0 to 10, first / second review | Without | With |
| --- | --- | --- |
| Architecture | 6 / 6 | 9 / 8 |
| Clean code | 8 / 8 | 8 / 7 |
| Correctness | 8 / 9 | 9 / 8 |
| Security | 8 / 8 | 9 / 9 |
| Tests | 8 / 8 | 9 / 9 |
| Frontend code | 8 / 8 | 8 / 8 |
| Interface | 7 / 7 | 8 / 8 |
| **Preferred** | 0 of 2 | **2 of 2** |

For the harness, the reviewer named the separate domain layer, a database key that makes double booking
impossible, a permission declared and tested on every route, and tests with competing processes. On the
screens: your own bookings stand out from other people's, a summary stays beside the schedule, and a
member who opens an admin page gets an explanation instead of a silent redirect.

Against it: the refund preview, a room page that downloads every booking to mark which ones are yours,
and a schedule that is a long scroll on a phone. There, the version without the harness is more compact.

### Cost and time

| | Without | With |
| --- | --- | --- |
| Harness setup | none | 5.8 min · US$ 1.85 |
| First session | 9.3 min · US$ 1.47 | 19.5 min · US$ 3.90 |
| Second session | 4.9 min · US$ 1.02 | 15.6 min · US$ 4.28 |
| **Total** | **14.2 min · US$ 2.49** | **40.9 min · US$ 10.04** |
| Turns | 161 | 535 |

Without counting the setup, the harness arm cost 3.3× and took 2.5× as long. The second session is where
most of the difference is, and part of it was waste: see the first item under *What went wrong*.

## Screens

Left: without the harness. Right: with it.

**Room schedule**

![Room schedule, desktop](benchmark/04-sala-horarios-desktop.png)

<img src="benchmark/04-sala-horarios-mobile.png" alt="Room schedule, mobile" width="640">

**Rooms**

![Rooms, desktop](benchmark/03-salas-desktop.png)

**Cancelling, with the refund shown first**

![Cancel dialog, desktop](benchmark/06-cancelamento-desktop.png)

**My bookings**

<img src="benchmark/05-minhas-reservas-mobile.png" alt="My bookings, mobile" width="640">

**Room administration and revenue report**

![Room administration, desktop](benchmark/08-admin-salas-desktop.png)

![Revenue report, desktop](benchmark/09-admin-receita-desktop.png)

<details>
<summary>All other screens</summary>

![Sign in, desktop](benchmark/01-login-desktop.png)
<img src="benchmark/01-login-mobile.png" alt="Sign in, mobile" width="640">

![Wrong password, desktop](benchmark/02-login-erro-desktop.png)
<img src="benchmark/02-login-erro-mobile.png" alt="Wrong password, mobile" width="640">

<img src="benchmark/03-salas-mobile.png" alt="Rooms, mobile" width="640">

![My bookings, desktop](benchmark/05-minhas-reservas-desktop.png)
<img src="benchmark/06-cancelamento-mobile.png" alt="Cancel dialog, mobile" width="640">

![Member opening an admin page, desktop](benchmark/07-membro-em-area-admin-desktop.png)
<img src="benchmark/07-membro-em-area-admin-mobile.png" alt="Member opening an admin page, mobile" width="640">

<img src="benchmark/08-admin-salas-mobile.png" alt="Room administration, mobile" width="640">
<img src="benchmark/09-admin-receita-mobile.png" alt="Revenue report, mobile" width="640">

</details>

## What went wrong with the harness

1. **The agent looked at the same screens twice.** In the second session it edited one comment after the
   visual review, took 33 new pictures and opened all of them again. `harness look` now lists only the
   pictures that differ from ones already opened. The numbers above are from before that change.
2. **The refund preview is computed in the browser, again.** It uses the device clock and a second copy
   of the policy, and the server does not check the amount the person saw. Without the harness, the server
   quotes the amount and refuses to cancel if it changed. No rule of the harness asks for that yet.
3. **Rule updates wait for a person.** The second request changed the cancellation policy, but a project
   rule still describes the old one: the agent may not edit rules or decision records without approval,
   and nobody was there to approve. It said so in its report.

Of the 16 refusals in the harness arm, 5 came from the harness: a new dependency, a decision record, an
inline script that named a protected path, and two reads of a path known only at run time.

## Limits

- One pair of runs per round, one model, one task. Three pairs were planned: the other two were cut short
  by a usage limit and discarded.
- An earlier start of this round was discarded too. The example of a visual concept in the skill was a
  clinic's schedule, too close to the task. The examples are now about a repair shop.
- The second session without the harness started about 50 minutes after the first, because the benchmark
  runner stopped between them. The project folder was the one the first session left.
- The harness was improved after seeing the first round, on the same task. A different task would be a
  fairer test.
- The reviewer is a Claude model judging Claude's work, and its scores are opinions.
- A small new project in two sessions is not the case a harness is built for. Nothing here measures
  lost context over many sessions.
- Claude Code asked for its own approvals in both arms (11 refusals with the harness, 6 without).
- Screens were captured in a headless browser with an `en-US` locale, so native date fields show
  that format.
- Between the runs and the results, the evaluation was corrected in two places: a shared TypeScript
  config was counted as a project, and the reviewer's copy still named the harness. Delivered code was
  never edited.
