# Tasks

## 1. Module

- [x] 1.1 Add `module-output-sync.ts` with client selection, serialize and coalesce ordering, version-guarded delivery, the desktop step, after-commit dispatch, `syncAll` and `close`.
- [x] 1.2 Unit tests through its own interface: client selection, serialization, coalescing (including test sources), stale-version skip, desktop step after a failed browser source, error isolation between modules, after-commit dispatch, unknown and duplicate modules, draining on close.

## 2. Runtime composition

- [x] 2.1 Register Timers, Music and Videos; remove the three sync bodies, the two tail serializers, the coalescer and the two commit ladders.
- [x] 2.2 Use the shared client selection for the Timers cue player.
- [x] 2.3 Drain output sync on close before the desktop sink closes.

## 3. Verification

- [x] 3.1 Existing runtime tests, including `runtime-desktop-overlay.test.ts` and the smoke test, pass unchanged.
- [x] 3.2 Repo gates: lint, typecheck, unit tests, build, overlay Playwright flows.
- [x] 3.3 Rebuilt isolated dev runtime: Timers, Music and Videos browser sources update after a config change.
