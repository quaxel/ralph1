# Ralph iOS Starter Kit - Plan Schema

## Feature fields

Each feature JSON file (`plans/prd.json` and `plans/backlog/*.json`) supports:

- `feature` (string): display name of the feature.
- `feature_priority` (integer): larger value is processed first.
- `depends_on` (array of strings): dependency references that must be done before this feature can run.
- `stories` (array): execution units. A story is pending unless `done === true` or `passes === true`.

## depends_on references

Each dependency entry can reference:

- Feature name from another file's `feature` field. Example: `"Auth"`.
- File basename with or without `.json`. Example: `"auth.json"` or `"auth"`.

A feature is eligible only when all dependencies are already completed.

Completion is true when the dependency feature is:

- moved under `plans/done/`, or
- marked with `done: true`.

If a dependency cannot be resolved to any known feature, the feature is treated as blocked.

## Queue ordering

Among eligible features, the queue sorts by:

1. `feature_priority` descending
2. filename ascending

`plans/prd.json` uses default priority `-1` unless it explicitly defines `feature_priority`.

## Done tracking

When a feature has no pending stories (or `done: true`), it is moved to:

- `plans/done/<timestamp>_<originalname>.json`

The queue also updates:

- `plans/done/index.json`

Each done record includes:

- `done_feature_name`
- `original_filename`
- `done_at`

Dependency resolution checks both `plans/done/index.json` and existing `plans/done/*.json` files.

## Feature AGENTS.md files

When the queue selects a feature to run, it also writes:

- `plans/agents/<feature-slug>/AGENTS.md`

This file captures the active feature context (`feature`, source plan file, `feature_priority`, `depends_on`) and the execution rules for the agent.
