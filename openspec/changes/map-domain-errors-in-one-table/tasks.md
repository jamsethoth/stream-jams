# Tasks

## 1. Table

- [x] 1.1 Add `http/domain-error-table.ts`: scoped, ordered entries, `mapDomainError` and the `mapDomainErrors` handler wrapper.
- [x] 1.2 Move the global handler's inline mappings into the table's `global` scope.
- [x] 1.3 Table-driven test: every entry, exact response JSON, unmapped and cross-scope errors, validation errors, and the route handler chaining to the app handler.

## 2. Routes

- [x] 2.1 Convert timers, timer automation, Screen Effects, moderation, overlay modules, overlay outputs, playback operations, automation controls and `/alerts/test`.
- [x] 2.2 Convert alert sets, management assets, management providers, and the music reconnect and credential routes; delete their `send*Error` helpers.
- [x] 2.3 Leave the alert editor, Streamer.bot subscription, Twitch reward catalog and music pairing catches in place.

## 3. Verification

- [x] 3.1 Lint with the error-provenance check, typecheck, full Vitest suite, build and the management-error Playwright specs.
- [x] 3.2 Live check on the dev instance: two domain errors through the management UI, same status and copy as on main.
