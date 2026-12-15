## Why

`AGENTS.md` asks for thin Fastify handlers, but route handlers each restated their own error mapping: on origin/main 7f618c56 the route files held 105 `try` blocks and 16 `send*Error` functions, while the global error handler in `app.ts` mapped two error classes of its own. The same domain error maps to different codes in different route families (for example `RuntimeMaintenanceUnavailableError` is `TIMER_MAINTENANCE_ACTIVE`, `PROVIDER_MAINTENANCE_ACTIVE`, `CONFIGURATION_MAINTENANCE_ACTIVE` or `AUTOMATION_MAINTENANCE_ACTIVE`), so the mapping was spread over many files with no single place to read it.

This is candidate 5 of the architecture review of 2026-12-14 (`C:\StreamJamsDev\briefs\architecture-review-2026-12-14-stream-jams.html`, card `c5`), approved by the maintainer on 2026-12-14 as a refactor with no response change.

## What Changes

- `apps/server/src/http/domain-error-table.ts` holds one table from domain error to HTTP status and response body. Entries are grouped by scope, one per route family, and are tried in order; the first match answers. Because one class can map to different codes per family, an entry belongs to a scope.
- A converted route wraps its handler: `mapDomainErrors(scope, handler)`. The wrapper catches what the handler throws, answers it from the scope's entries, and rethrows anything they do not match to the app's handler. It covers exactly what the old per-route `try` covered: preHandler, body-parser and serialization failures never reach it, and the response is still sent from the handler, so headers are untouched. A Fastify route `errorHandler` was tried first and rejected in review: it also sees hook and serialization failures, and a synchronous rethrow of a non-`Error` value turns into a 200 payload.
- The app's global handler consults the table's `global` scope, which now holds the two classes it mapped inline (`AudioOutputError`, uncaused `HttpResponseError`) and the unsupported media type error. Anything else is still a logged 500 with an error ID.
- Converted handlers lose their `try`/`catch`: parse input, call the module, return. The `send*Error` helpers of the converted families are deleted.
- Converted families: timers (management and automation), Screen Effects, moderation, overlay modules, overlay outputs, playback operations, automation controls, `/alerts/test`, alert sets, management assets, management providers, and the music reconnect and credential routes.

## Left In Place

- Alert editor routes keep `sendAlertEditorCommandError`: it records each failure to the alert's error log with a reference ID before it responds.
- Streamer.bot subscription routes keep `sendSubscriptionError`: it logs a protocol error before answering 502. The Twitch reward catalog route keeps its catch: it logs every failure.
- Music pairing routes keep their bare `catch` blocks: they answer every failure, not one class, with a bounded 404 or 409.
- Other route files with inline ladders (`assets.ts`, `automation-pairing.ts`, `web-shell.ts`, `diagnostics.ts`, `config.ts`, and the rest) are a follow-up.

## Impact

- No change to routes, status codes, error codes, messages, headers or response key order. Existing `inject()` route tests pass unchanged.
- Unmapped failures, including rejected non-`Error` values, still reach the app's handler as logged 500s with an error ID.
