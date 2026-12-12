## Why

The Streamer.bot WebSocket accepts frames up to the `ws` default of 100 MiB, and the protocol client copies the whole `GetEvents` catalog before the management contract's catalog bounds run (backlog BL-107, found in the review of stream-jams PR #231). A misbehaving or hostile local peer could make Stream Jams buffer and copy far more than any real Streamer.bot message needs.

## What Changes

- The Node Streamer.bot socket sets `maxPayload` to 1 MiB. The largest real message measured on Streamer.bot 1.0.7 is `GetEvents` at 10,120 bytes (45 sources, 139 Twitch event types, 464 in all), so the limit leaves about 100 times headroom. The limit also applies to the decompressed size of a compressed frame.
- An oversized frame closes the socket with code 1009. The client reports it like any other WebSocket error (no payload in status or diagnostics) and reconnects through the existing bounded backoff.
- The protocol client rejects a `GetEvents` catalog with more than 100 sources, or more than 500 event types in one source, before it reads or copies any event type. The bounds come from one exported core constant that the management catalog and selection schemas also use.

## Capabilities

### Modified Capabilities

- `streamerbot-protocol-client`: adds a message-size limit and catalog bounds applied while parsing `GetEvents`.

## Impact

- `apps/server/src/modules/streamerbot/node-streamerbot-socket.ts`, `streamerbot-client.ts` and their tests.
- `packages/core/src/management/contracts.ts`: the existing bounds (100 sources, 500 event types per source) move into `streamerBotCatalogLimits`; values unchanged.
- No API, database or UI change.
