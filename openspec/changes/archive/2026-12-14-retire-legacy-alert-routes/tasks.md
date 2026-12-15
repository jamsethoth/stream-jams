# Tasks

## 1. Server

- [x] 1.1 Re-check for callers of `/alerts/rules` and `/alert-collections` in `apps/web`, `apps/desktop`, `scripts`, `tests`, docs and the dev tooling folder; only tests and an archived acceptance script used them.
- [x] 1.2 Remove the `/alerts/rules` handlers from `alerts.ts`, keeping `GET /alerts/activation` and `POST /alerts/test`.
- [x] 1.3 Delete `collections.ts` and its test, and its registration in `app.ts` and the route test app.

## 2. Core

- [x] 2.1 Confirm each `AlertService` method's callers with grep and `tsc -b`.
- [x] 2.2 Delete the mutation methods nothing else calls, their input schemas and error classes, and the `generateId` dependency; keep `listCollections`, `listRules`, `listActiveRules` and `getActivationState`.
- [x] 2.3 Narrow the Alert Set management service's `ManagedAlertService` type to `listCollections` and `listRules`.
- [x] 2.4 Commit Alert Set rename through the aggregate mutation store with the stored set as `expectedCollections`, then delete `updateCollection`, `LastActiveAlertCollectionError` and `AlertCollectionNotFoundError`.
- [x] 2.5 Seed the starter set in `createSet` before creating the new set, so a profile always has an active set.
- [x] 2.6 Make the store's stale-read failure a typed `AlertAggregateConflictError` and map it to `409 ALERT_CONFIGURATION_CHANGED` for Alert Set commands and Alert editor saves.

## 3. Tests

- [x] 3.1 Runtime smoke and desktop-overlay tests find the starter Follow alert through `GET /management/alert-sets` and `GET /management/alert-sets/:setId`, and seed a set through `POST /management/alert-sets`.
- [x] 3.2 Packaged desktop Playwright specs (`overlay-host`, `media-streaming-recovery`, `media-streaming-resources`, `media-streaming-stall`) use the same management lookup.
- [x] 3.3 Move behaviour coverage: core service tests cover the kept methods; external-identity rejection moves to the Alert Set management service test.
- [x] 3.4 Runtime smoke test: every retired method and path returns the normal 404 body and leaves stored rules and sets unchanged; `GET /alerts/activation` still answers.
- [x] 3.5 Alert Set management tests: rename commits one guarded aggregate mutation and keeps which set is active; duplicate names and missing sets are rejected without a commit; `createSet` as the first call leaves the active starter plus the new inactive set.
- [x] 3.6 Runtime backup smoke test creates a set as the profile's first Alert call, then exports, restores and reloads.
- [x] 3.7 Store test: a stale collection or rule fails with `AlertAggregateConflictError` and writes nothing. Route tests: a set command and an editor save that lost a race answer `409`, and the editor save records its error with a reference ID.
- [x] 3.8 Route test over the real SQLite store: a rename that read a stale set answers `409 ALERT_CONFIGURATION_CHANGED` and keeps the other writer's change. Service test: a first set named like the starter is rejected as a name conflict.

## 4. Verification

- [x] 4.1 Lint, typecheck, unit tests, build and Playwright e2e.
- [x] 4.2 Create and edit an Alert Set on a rebuilt isolated dev runtime.
- [x] 4.3 `overlay-host.spec.ts` passes in the CI `test:desktop` job; the three `@hardware` media-streaming specs pass on the maintainer's machine (`corepack pnpm test:desktop:media-streaming:hardware`).
