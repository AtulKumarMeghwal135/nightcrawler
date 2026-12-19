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

Crash behavior: if the process is stopped between steps, Omega resumes the run without repeating finished work. If it is stopped in the middle of a step, Omega refuses to blindly repeat that step, and the stage scripts recover from the task file and Git.

Tirion runs inside a bubblewrap sandbox (`bin/sandboxed-tirion`). It can see only the target repository and its own program and state folders, not your home directory or credentials.

## Built with

- Tirion: the repair worker, and a tool used to build parts of this repository
- Omega (`@future-agi/omega-core`): the agents and durable runs
- SonarQube Cloud: the issue source and the quality gate
- Gemini models through the Google API
- TypeScript on Node.js 22

## How this was built, honestly

Most of the source was written in conversation with an AI assistant (Claude), directed and run step by step by the author. Parts of this repository, including the tests, were written with Tirion. The commit history shows which commits were made this way. The project's demo target is a separate repository whose issues were planted on purpose for testing.

## Quick start

Requirements: Node.js 22 or newer, Git, the GitHub CLI (`gh`, signed in), Tirion, and bubblewrap on Linux.

1. Clone the target repository next to this one as `~/nightjanitor-demo` (see "Demo target" below).
2. Create a private `.env` file in this folder with `GEMINI_API_KEY` and `NJ_TIRION_BIN` (the full path to `bin/sandboxed-tirion`). Never commit it. It is already in `.gitignore`.
3. Install dependencies: `npm install`
4. Run a short shift: `RUN_HOURS=0.25 DELAY_SECONDS=120 NJ_FRESH=1 node --env-file=.env src/shift.ts`

Settings (environment variables): `RUN_HOURS`, `DELAY_SECONDS`, `IDLE_SECONDS`, `NJ_MODEL`, `NJ_STOP_WHEN_IDLE`, `NJ_FRESH`, `NJ_BACKOFF_SECONDS`.

The shift writes `runs/night.log` (a timestamped log of every stage), `runs/tasks.json` (the task queue) and `runs/report.md` (the morning report).

## Demo target

The target repository is https://github.com/AtulKumarMeghwal135/nightjanitor-demo. It contains small modules with deliberately planted `typescript:S7773` issues (calls such as `parseInt` and `isNaN` that should be `Number.parseInt` and `Number.isNaN`) and tests that must keep passing. The target path and SonarQube project key are currently fixed in `src/agents/*.ts`. Making them configurable is future work.

## Tests

    npm test

## License

MIT. See `LICENSE`.
