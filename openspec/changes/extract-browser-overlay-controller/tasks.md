# Tasks

## 1. Pin current behaviour

- [x] 1.1 Write the composition scenarios against a small harness and pass them on the old `OverlayApp`.
- [x] 1.2 Add a rendered StrictMode remount test that passes on the old code.

## 2. Controller

- [ ] 2.1 Add `OverlayController` and make `OverlayApp` subscribe to it.
- [ ] 2.2 Point the pinned scenarios at the controller without changing their assertions.
- [ ] 2.3 Remove the rendered lifecycle cases that the controller tests now cover, and list in the PR where each went.
- [ ] 2.4 Add backlog rows for the behaviour found and left alone.

## 3. Verification

- [ ] 3.1 Lint, typecheck, unit tests, build with the bundle check, Storybook gates and the Playwright overlay specs.
- [ ] 3.2 Live check on the dev instance in a browser and in the dev OBS: an alert, a timer updating during an alert, mute, and a service restart.
