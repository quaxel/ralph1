# Pipeline Dashboard

## Overview

The pipeline dashboard provides a read-only view into the Ralph queue, dependency status, done history,
and run timeline. It pulls data directly from repository files:

- `plans/prd.json`
- `plans/backlog/*.json`
- `plans/done/index.json`
- `plans/done/*.json`
- `progress.txt`
- `STOP_REPORT.md`
- `CURRENT_PROMPT.md`
- `plans/agents/*/AGENTS.md`

## Run the web dashboard

```sh
cd /Users/muharremdedeoglu/Development/RalphPipeline
npm run dashboard
```

Default port is `3210`. Override with `DASHBOARD_PORT=4000`.

## Terminal view

```sh
cd /Users/muharremdedeoglu/Development/RalphPipeline
npm run dashboard:text
```

Optional JSON output:

```sh
cd /Users/muharremdedeoglu/Development/RalphPipeline
npm run dashboard:json
```

## Endpoint catalog

- `GET /api/pipeline/overview`
- `GET /api/pipeline/queue`
- `GET /api/pipeline/blocked`
- `GET /api/pipeline/done`
- `GET /api/pipeline/timeline`
- `GET /api/pipeline/files`
- `GET /api/pipeline/errors`
- `GET /api/pipeline/export?type=overview|blocked|done`
- `GET /api/pipeline/stream` (SSE)
- `POST /api/pipeline/projects/start` (start prompt-first project run from dashboard)
- `GET /api/pipeline/projects/jobs` (list project run jobs)
- `GET /api/pipeline/projects/jobs/:id` (project run job details + logs)

## Health warnings

The dashboard emits warnings when:

- progress data is older than 24 hours
- no eligible queue items exist but blocked items do
- `plans/done/index.json` is invalid JSON

To append warnings into `progress.txt`, run:

```sh
npm run dashboard:text -- --write-warnings
```

## Notes

- Pipeline data endpoints are read-only; project start endpoint triggers autopilot execution.
- Cache is based on file mtimes in `plans/` and `ralph/`. Disable with `DASHBOARD_CACHE=0`.
