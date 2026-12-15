## Why

PR #252 (`map-domain-errors-in-one-table`) moved half of the route handlers' error translation into `apps/server/src/http/domain-error-table.ts` and left the remaining inline ladders for a follow-up. On origin/main 4c179132 the route files still hold 50 `try` blocks. (`git grep 'try {'` reports 52; two of those are `ViteManifestEntry {` in `web-shell.ts`.)

The maintainer approved this follow-up to architecture candidate 5 on 2026-12-15, as a refactor with no response change.

## What Changes

- 25 `try` blocks go. Their handlers are wrapped in the existing `mapDomainErrors(scope, handler)`; no second mechanism is added.
- New table scopes: `asset-file`, `asset-import`, `asset-preview`, `audio-outputs`, `automation-pairing`, `data-overlays`, `desktop-config`, `diagnostics`, `manual-events`, `media`, `overlay-assets`, `server-config`, `tts` and `videos`. Asset delivery needs four of them because the same storage error answers differently for a management file, a preview, a media handle and an overlay.
- `MediaCapacityError` extends `MediaUnavailableError`, so its entry comes first in every scope that has both.
- The Videos scope and retired-queue errors move from the route file to `video-request-intake.ts`, so the table can import them without a cycle.

## Left In Place

25 `try` blocks stay:

| Catch | Count | Why |
| --- | --- | --- |
| Alert editor routes | 5 | Record each failure to the alert's error log with a reference ID before responding. |
| `assets.ts` replacement | 1 | Answers inside the media mutation. A throw would skip the mutation's committed cleanup and answer after the lock is released. |
| `assets.ts` post-commit refresh | 1 | Logs and continues; the replacement is already committed. |
| `assets.ts` media owner release | 2 | `try`/`finally` cleanup with no catch. |
| Configuration restore | 1 | Logs the blocked restore with its reference ID, at a level that depends on the code. |
| Music pairing | 3 | Answer every failure, not one class, with a bounded 404 or 409. |
| Overlay surfaces | 1 | Translates to an `HttpResponseError` with a cause, which the app handler logs and answers with an error ID. A table entry would drop both. |
| Overlay socket | 1 | WebSocket composition, not an HTTP response. |
| Playback replay | 1 | The 404 message names the requested item, which the conflict error does not carry. |
| Streamer.bot subscriptions | 3 | Log a protocol error before answering 502. |
| Twitch account | 3 | Log every failed provider call before responding. |
| Twitch reward catalog | 1 | Logs every failure. |
| Web shell manifest | 2 | Translate file and parse failures to a 503 with a cause, inside the renderer rather than a handler. |

## Impact

- No change to routes, status codes, error codes, messages, headers or response key order. Existing `inject()` route tests pass unchanged.
