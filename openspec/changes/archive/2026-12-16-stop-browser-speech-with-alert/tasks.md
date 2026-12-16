# Tasks

## 1. Fix

- [x] 1.1 Reproduce the bug in Chrome on the dev instance.
- [x] 1.2 Add tests for stop, skip after the picture ended, normal end, mute, disconnect, two alerts' speech and no speech support. The stop test fails on the old code.
- [x] 1.3 Add the overlay's speech queue, and use it from the controller and `OverlaySurface`.
- [x] 1.4 Remove BL-116 from the backlog.

## 2. Verification

- [x] 2.1 Lint, typecheck, web tests, build with the bundle check and the Playwright overlay specs.
- [x] 2.2 Repeat the live check on the fixed build, in Chrome, Edge and the OBS 33 browser source.
