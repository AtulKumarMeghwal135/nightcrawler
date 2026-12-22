# NightCrawler

NightCrawler is an overnight maintenance crew for a codebase. While you sleep, it finds issues that SonarQube Cloud has already flagged, fixes the safe ones on isolated Git branches, proves each fix with ordinary code, and leaves you one pull request and a morning report. It never merges anything. A human does.

Built for the WeMakeDevs Night Shift Hackathon.

## The one rule behind the design

The AI only edits code. Ordinary, deterministic code decides whether the edit is accepted. An agent's own summary is never treated as evidence. Examples from this repo:

- A fix is accepted only if exactly one file changed, it is the right file, the diff really removes the flagged call, and the tests pass.
- After each agent run, plain code checks that the stage really ran before the run counts as done.
- Every fix is stacked on one staging branch and checked by the SonarQube Cloud quality gate on that exact commit. A fix that fails the gate is removed from the branch.
- Only rules on an allowlist are fixed automatically. Anything unknown, or anything about security, goes to "needs human review".

A real example of why this matters: in one run, Tirion reverted an earlier fix while the tests, the one-file check and the quality gate all still passed. The merged diff showed it. That produced the `stillFlagged` and `patchHelps` checks in `src/policy.ts`.

## How it works

Four Omega agents take turns, each with only the tools its job needs. Each agent runs as an Omega durable run, and the shift state is saved to disk, so a stopped shift resumes where it stopped.

| Agent | Job | Stage script |
|---|---|---|
| Scout | Sync with GitHub, then fetch open SonarQube Cloud issues into a task queue | `reconcile`, `scout` |
| Repairer | Have Tirion fix one safe task on an isolated branch, then verify and stage it | `repair` |
| Publisher | Push staged fixes, open or update one pull request, wait for the quality gate | `publish` |
| Reporter | Write the morning report | `report` |

Crash behavior: if the process is stopped between steps, Omega resumes the run without repeating finished work. If it is stopped in the middle of a step, Omega refuses to blindly repeat that step, and the stage scripts recover from the task file and Git. This was tested on the real system: a `kill -9` in the middle of a Tirion repair, then a restart. The new process found the half-finished run, started a fresh one, and completed the same fix.

When the model provider is busy (HTTP 503) or over quota, the shift waits and retries. On the last attempt of a role it switches to a fallback model. It stops early only after 12 failed cycles in a row (`NJ_MAX_FAILURES`).

Tirion runs inside a bubblewrap sandbox (`bin/sandboxed-tirion`). It can see only the target repository and its own program and state folders, not your home directory or credentials.

## Built with

- Tirion: the repair worker, and a tool used to build parts of this repository
- Omega (`@future-agi/omega-core`): the agents and durable runs
- SonarQube Cloud: the issue source and the quality gate
- Google AI models on the free tier: Gemma 4 26B runs the agents, and Gemini 3.5 Flash Lite runs Tirion and serves as the fallback model
- TypeScript on Node.js 22

## How this was built, honestly

AI assistants helped plan, write and review this code under the author's direction: ChatGPT, used for early planning; Claude, used in conversation to design, draft and review the source; and Tirion, which wrote the unit tests and does the repairs at runtime. The author chose the design, ran every command, and reviewed and merged every pull request on the demo target. The unit tests in `test/policy.test.ts` were written by Tirion (the prompt is kept in `prompts/`). One assertion was corrected by hand to match SonarQube Cloud's real message format, and the tests were checked by deliberately breaking `src/policy.ts` and confirming they fail. The commit history shows which commits were made this way. The project's demo target is a separate repository whose issues were planted on purpose for testing.

## Quick start

Requirements: Node.js 22 or newer, Git, the GitHub CLI (`gh`, signed in), Tirion, and bubblewrap on Linux.

1. Clone the target repository next to this one as `~/nightjanitor-demo` (see "Demo target" below).
2. Create a private `.env` file in this folder with `GEMINI_API_KEY` and `NJ_TIRION_BIN` (the full path to `bin/sandboxed-tirion`). Never commit it. It is already in `.gitignore`.
3. Install dependencies: `npm install`
4. Run a short shift: `NJ_MODEL=google:gemma-4-26b-a4b-it RUN_HOURS=0.25 DELAY_SECONDS=120 NJ_FRESH=1 node --env-file=.env src/shift.ts`

Settings (environment variables): `RUN_HOURS`, `DELAY_SECONDS`, `IDLE_SECONDS`, `NJ_MODEL`, `NJ_FALLBACK_MODEL`, `NJ_MAX_FAILURES`, `NJ_STOP_WHEN_IDLE`, `NJ_FRESH`, `NJ_BACKOFF_SECONDS`. Tirion's own model is set with `TIRION_MODEL` (default `gemini-3.5-flash-lite`).

The shift writes `runs/night.log` (a timestamped log of every stage), `runs/tasks.json` (the task queue) and `runs/report.md` (the morning report).

## Running on free-tier models

This project was built and run without paid API usage. What the author observed on a free Google AI Studio project in December 2026 (limits can change):

- `gemini-3.5-flash-lite`: 500 requests per day, 15 per minute. One Tirion repair uses about 7 requests.
- `gemini-3.8-flash`: 20 requests per day, so it cannot carry a whole night.
- `gemma-4-26b-a4b-it`: a large daily limit, but it often answers HTTP 503 "high demand". The retry, back-off and fallback logic exists because of this.

One full cycle (scout, repair, publish, report) costs roughly 7 agent requests plus about 7 Tirion requests. For a long run, use a delay between cycles (for example `DELAY_SECONDS=540`) so the daily limit lasts.

## Demo target

The target repository is https://github.com/AtulKumarMeghwal135/nightjanitor-demo. It contains small modules with deliberately planted `typescript:S7773` issues (calls such as `parseInt` and `isNaN` that should be `Number.parseInt` and `Number.isNaN`) and tests that must keep passing. The target path and SonarQube project key are currently fixed in `src/agents/*.ts`. Making them configurable is future work.

## Tests

    npm test

The tests cover the policy checks in `src/policy.ts` (which tasks may be attempted, whether a flagged call is still present, whether a patch really removes it).

## Evidence of the unattended run

One unattended run on 22 December 2026, from 04:35:41Z to 10:44:22Z (10:05 to 16:14 IST): **6 hours 8 minutes 41 seconds**. It was started with:

    NJ_MODEL=google:gemma-4-26b-a4b-it RUN_HOURS=6.1 DELAY_SECONDS=540 NJ_FRESH=1 node --env-file=.env src/shift.ts

The author only read the log and the queue file while it ran. The unedited files are in [`evidence/`](evidence/): `night.log`, `report.md`, `tasks.json`, `stages.jsonl`, and the SHA-256 of the log in `night.log.sha256`. The numbers below were counted from `night.log` with `grep`.

| What | Count |
|---|---|
| Cycles | 28 |
| Fixes made by Tirion, verified, and staged in the pull request | 13 |
| Issues found already fixed by an earlier staged fix (no repair needed) | 14 |
| Fixes rejected by the tests | 1 |
| Model provider busy or over quota (HTTP 503 or quota) | 35 |
| Times the fallback model was used | 8 |
| Stage crashes, detected and retried | 2 |

What the log shows, in plain words:

- The 13 verified fixes are in one pull request on the demo repository: [nightjanitor-demo #15](https://github.com/AtulKumarMeghwal135/nightjanitor-demo/pull/15). The author reviewed the diff before any merge.
- One fix was rejected because the tests failed on it, and its branch was discarded (`night.log`, line 356). The log records that the tests failed, not why.
- Two `scout` stages crashed on a transient network error (`ENETUNREACH`). In both cases the plain-code check noticed that the stage had not really succeeded, did not trust the agent's summary, and the retry worked.
- The model provider was busy 35 times. The shift waited and retried, and on the last attempt of a role it used the fallback model.

A separate, shorter pull-the-plug test (a `kill -9` in the middle of a Tirion repair, then a restart) is shown in the demo video and is not part of this log.

## License

MIT. See `LICENSE`.
