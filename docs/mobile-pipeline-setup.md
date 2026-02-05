# Mobile Pipeline Setup

## Scope

This repository is now prepared to run a mobile-app delivery queue with Ralph.

Primary plan files:

- `plans/prd.json` (Mobile Foundation)
- `plans/backlog/mobile-design-system.json`
- `plans/backlog/mobile-navigation.json`
- `plans/backlog/mobile-auth.json`
- `plans/backlog/mobile-home-feed.json`
- `plans/backlog/mobile-offline-sync.json`
- `plans/backlog/mobile-ci-cd.json`

## Run

```sh
cd /Users/muharremdedeoglu/Development/RalphPipeline
MAX_ITERATIONS=1 npm run ralph
```

The run creates:

- `CURRENT_PROMPT.md` (active feature prompt)
- `plans/agents/<feature>/AGENTS.md` (active feature context)
- `progress.txt` (run timeline)

These runtime files are ignored by git via `.gitignore`.

## Autopilot Run

Use autopilot when you want Codex to execute pending stories end-to-end.

```sh
cd /Users/muharremdedeoglu/Development/RalphPipeline
npm run autopilot
```

Autopilot flow:

1. Selects the next eligible feature.
2. Resolves application project identity (`AUTOPILOT_APP_NAME` -> `plans/prd.json` -> selected feature).
3. Creates/reuses a dedicated git repository under `projects/<app-slug>/`.
4. Writes `CURRENT_PROMPT.md` and `plans/agents/<feature>/AGENTS.md`.
5. Runs Codex non-interactively against the selected prompt.
6. Runs `npm test` in the application repository by default for verification.

Useful environment controls:

- `AUTOPILOT_ITERATIONS` (default `1`): number of queue cycles to run.
- `AUTOPILOT_APP_NAME=\"My App\"`: force project naming for app repo creation.
- `AUTOPILOT_PROJECTS_DIR=\"projects\"`: base directory for per-app repositories.
- `AUTOPILOT_VERIFY=0`: disable post-agent verification command.
- `AUTOPILOT_VERIFY_CMD=\"npm test\"`: custom verification command.
- `AUTOPILOT_AGENT_CMD=\"...\"`: custom agent command.
- `AUTOPILOT_DRY_RUN=1`: skip agent execution and only perform selection/prompt generation.

## Prompt-First Mode

If you want to define only a detailed project prompt and let pipeline prepare plan files automatically:

```sh
cd /Users/muharremdedeoglu/Development/RalphPipeline
npm run autopilot:brief -- "Build a B2B field-sales mobile app with offline sync, map-based check-ins, and role-based dashboards."
```

What this mode does:

1. Generates `plans/prd.json` and `plans/backlog/*.json` from your prompt.
2. Resets done/index state for a fresh project run.
3. Starts autopilot and continues normal queue execution.

Optional controls:

- `AUTOPILOT_BRIEF="..."` as an alternative to CLI text.
- `AUTOPILOT_PLAN_PAYLOAD_FILE="path/to/payload.json"` to test with a local planner payload instead of calling Codex.

## Dashboard Start

The web dashboard now includes a `New Project` panel where you can:

1. Enter app name (optional),
2. Paste a detailed brief,
3. Start the prompt-first run,
4. Track job status/logs live.

## Queue Rule

Eligible features are ordered by:

1. `feature_priority` descending
2. filename ascending

Dependencies are resolved by feature name or file name references in `depends_on`.
