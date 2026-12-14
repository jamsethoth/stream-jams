# Tasks

## 1. Server

- [x] 1.1 Re-check for callers of `/alerts/rules` and `/alert-collections` in `apps/web`, `apps/desktop`, `scripts`, `tests`, docs and the dev tooling folder; only tests and an archived acceptance script used them.
- [x] 1.2 Remove the `/alerts/rules` handlers from `alerts.ts`, keeping `GET /alerts/activation` and `POST /alerts/test`.
- [x] 1.3 Delete `collections.ts` and its test, and its registration in `app.ts` and the route test app.

## 2. Core

- [x] 2.1 Confirm each `AlertService` method's callers with grep and `tsc -b`.
- [x] 2.2 Delete the ten mutation methods nothing else calls, their input schemas and error classes, and the `generateId` dependency; keep `listCollections`, `listRules`, `listActiveRules`, `getActivationState` and `updateCollection`.
- [x] 2.3 Narrow the Alert Set management service's `ManagedAlertService` type to the three methods it calls.

## 3. Tests

- [x] 3.1 Runtime smoke and desktop-overlay tests find the starter Follow alert through `GET /management/alert-sets` and `GET /management/alert-sets/:setId`, and seed a set through `POST /management/alert-sets`.
- [x] 3.2 Packaged desktop Playwright specs (`overlay-host`, `media-streaming-recovery`, `media-streaming-resources`, `media-streaming-stall`) use the same management lookup.
- [x] 3.3 Move behaviour coverage: core service tests cover the kept methods; external-identity rejection moves to the Alert Set management service test.
- [x] 3.4 Runtime smoke test: every retired method and path returns the normal 404 body and leaves stored rules and sets unchanged; `GET /alerts/activation` still answers.

## 4. Verification

- [x] 4.1 Lint, typecheck, unit tests, build and Playwright e2e.
- [x] 4.2 Create and edit an Alert Set on a rebuilt isolated dev runtime.
- [ ] 4.3 `overlay-host.spec.ts` passes in the CI `test:desktop` job; the three `@hardware` media-streaming specs pass on the maintainer's machine (`corepack pnpm test:desktop:media-streaming:hardware`).
