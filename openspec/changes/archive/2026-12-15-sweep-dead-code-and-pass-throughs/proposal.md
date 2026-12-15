# Proposal: Delete Dead Code And Pass-Throughs

## Why

The 2026-12-14 architecture review (candidate 6, card `c6`) found code that only tests reach, files that only forward to other files, and two names for the same object in runtime composition. Each is something to read, wire and keep compiling for no behaviour. The order in which the runtime shuts down, which protects SQLite from late writes, sat inside runtime composition without a test of its own. The maintainer approved the sweep on 2026-12-15 as two PRs; this is the first.

## What Changes

- The unreachable alert theme chooser, its preview, styles, test and story are deleted. The dormant starter-theme catalog in core and the editor's `template-preview` stay.
- `snapLayerGeometry` is deleted. The shared snapping tests already cover grid, canvas-edge and centre snapping.
- `PlaybackCoordinator` loses `pause`, `resume`, `mute`, `unmute`, `setDoNotDisturb`, `skipCurrent` and `persistPlaybackSafetyState`. Their tests now drive `skip` and `applySafetyState`, the methods production calls. Persist-before-apply stays covered in `PlaybackOperationsService`, which does the persisting.
- Core's `PlaybackQueue` loses `resume`, `mute`, `unmute` and `setDoNotDisturb`, whose only production callers were those coordinator methods. The maintainer added this during review. `setSafetyState` sets all three flags; `pause` stays because the coordinator calls it at shutdown.
- `LocalOverlayAccessService` requires a repository, because production always passes the SQLite one. The in-memory overlay key repository moves to server test support.
- The in-memory module config repository leaves the core barrel for `@stream-jams/test-support`. Core's own tests keep a small copy, because test support depends on core.
- `http/routes/management-ui.ts` is deleted. `app.ts` calls the registrars directly, and the registrars take the composition's dependency names.
- Runtime composition has one name for the playback operations service and one for the management simulation command, one Node WebSocket factory and one reference ID generator.
- `runtime/runtime-lifecycle.ts` owns tracked background work and teardown order. It replaces `tracked-runtime-task.ts` and the closing guard in runtime composition.

## Left In Place

- `InMemoryManagementSessionRepository`: production relies on it. Management sessions live in memory.
- `apps/desktop/src/diagnostic-checks/`.
- Every HTTP route, its order, pre-handlers, body limit and registration condition.

## Impact

- `apps/server`, `apps/web/src/management/alerts`, `packages/core`, `packages/test-support`. No schema, config, HTTP, WebSocket or visible change.
