# Tasks

## 1. Deletions

- [x] 1.1 Delete the alert theme chooser, preview, styles, test and story after a repo-wide search and typecheck show no other caller.
- [x] 1.2 Delete `snapLayerGeometry` and `SnapOptions`; confirm the shared snapping tests cover the same cases.
- [x] 1.3 Move the `PlaybackCoordinator` skip, pause and mute tests onto `skip` and `applySafetyState`, add the stale-occurrence case, then delete the test-only methods.
- [x] 1.4 Move the `PlaybackQueue` flag tests onto `setSafetyState`, then delete `resume`, `mute`, `unmute` and `setDoNotDisturb`.

## 2. In-memory repositories

- [x] 2.1 Require a repository in `LocalOverlayAccessService` and move the in-memory one to server test support.
- [x] 2.2 Move the in-memory module config repository out of the core barrel without a dependency cycle.
- [x] 2.3 Leave the management session repository where it is: production uses it.

## 3. Pass-throughs and aliases

- [x] 3.1 Delete `management-ui.ts`; call the registrars from `app.ts` in the same order and under the same conditions.
- [x] 3.2 One-off comparison of all 331 registered routes before and after: same order, methods, URLs, body limits and pre-handlers.
- [x] 3.3 Merge the playback operations and simulation aliases, the WebSocket factories and the reference ID generators.

## 4. Runtime lifecycle

- [x] 4.1 Add `runtime-lifecycle.ts` and use it in runtime composition; delete `tracked-runtime-task.ts`.
- [x] 4.2 Test teardown order, the closing guard, failure reports and cleanup failures.

## 5. Verification

- [x] 5.1 Lint, typecheck, the full Vitest suite, and the build with the bundle check.
- [x] 5.2 Storybook gates and the relevant Playwright specs.
- [x] 5.3 Live check on the dev instance with a throwaway home: Operations pause, mute, skip and replay; a simulated alert; a management login.
