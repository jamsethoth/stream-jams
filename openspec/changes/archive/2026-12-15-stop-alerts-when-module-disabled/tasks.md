# Tasks

## 1. Fix

- [x] 1.1 Add failing tests: the coordinator's stop and clear, an event still resolving, and the whole path through the runtime and the browser WebSocket.
- [x] 1.2 Add `PlaybackCoordinator.disable()` and call it from both module save paths.
- [x] 1.3 Recheck the module state before an event or a replay is queued.
- [x] 1.4 Remove BL-114 from the backlog.

## 2. Verification

- [x] 2.1 Lint, typecheck, unit tests and build.
- [x] 2.2 Live check on the dev instance in a browser and in the dev OBS: switch Alerts off during an alert with another waiting, then on again.
