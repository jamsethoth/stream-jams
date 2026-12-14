# Proposal: Move Module Output Sync Out Of Runtime Composition

## Why

On 2026-12-14 the maintainer approved candidate 2 of the 14 December architecture review. `apps/server/src/runtime/runtime-composition.ts` (2,214 lines on `4675ebe8`) wrote the same output sync once per overlay module: Timers, Music and Videos each filtered live clients, resolved a composition, delivered it to browser sources and synced the desktop overlay. Each had its own ordering code (two tail serializers and a coalescer), plus a fourth copy of the Timers client filter and two per-module commit ladders. The only tests were for the whole runtime. Draft PR #182 (data overlays) adds a fourth copy, and every later overlay module would add another.

## What Changes

- New `apps/server/src/runtime/module-output-sync.ts`: one plain module keyed by module id. It has a registration list, not a DI container or a module loader. Each overlay module registers:
  - `ordering`: `serialize` (every request runs, in order) or `coalesce` (requests made during a run collapse into one follow-up run, keeping any test-source request);
  - `version` (optional): a freshness value read before and after resolving; when it changes, the stale delivery is skipped;
  - `syncDesktop` (optional): the desktop overlay step;
  - `afterCommit`: what to do after the module's config is committed.
- The module owns client selection (`selectModuleOutputClients`), browser delivery, the desktop step, ordering, after-commit dispatch, `syncAll` and draining on `close`.
- Runtime composition registers Timers (serialize), Music (coalesce, versioned by revision and generation) and Videos (serialize). It keeps construction, subscriptions and cleanup. The Timers cue player uses the shared client selection.
- Both commit ladders become `moduleOutputSync.afterCommit(config)`. Alerts and Screen Effects keep their existing browser refresh.

## Behaviour

Public HTTP routes, WebSocket paths, overlay URLs, schema, config shape and visible workflows do not change. Only error paths and ordering inside one sync run differ:

- A browser source that fails to resolve no longer stops the desktop overlay step. Music and Videos used to skip the desktop step in that case; Timers already ran it. The run still reports the failure afterwards.
- A Timers run now syncs the desktop after its browser deliveries, not at the same time. A serialized run waits for all of its browser deliveries to settle before the next run starts.
- Desktop start-up and desktop surface changes start every module's sync together (`syncAll`). At start-up, a failure in one module no longer stops the later modules.
- Closing the runtime drains the Music coalescer explicitly, as it already did for the Timers and Videos tails.

## Fit For Data Overlays (#182)

Data overlays would register `ordering: "coalesce"`, `version: () => dataOutputRuntime.generation`, `syncDesktop: () => sink.syncData()` and an `afterCommit` that refreshes the runtime and then syncs. Its subscription would call `sync("data-overlays", { includeTest: true })`, because it also updates test sources. #182's `reserveComposition` ticket goes into the single delivery step in this module. #182 rebases onto this change after it merges.

## Out Of Scope

- Implementing data overlays.
- The Alerts and Screen Effects browser refresh (`refreshBrowserConfigurations`), which is not a per-module output sync.
