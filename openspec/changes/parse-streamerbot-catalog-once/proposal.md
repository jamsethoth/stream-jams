## Why

The Streamer.bot `GetEvents` catalog was checked four times, and two of the checks disagreed (architecture candidate N5, 2026-12-14). The protocol client checked only counts and non-empty strings, so an event identity with a control character passed the client. It then failed in the provider management service's catalog parse and showed up as a 502 from the subscription routes, three steps after it entered.

## What Changes

- `@stream-jams/core/streamerbot-catalog`, a server-only subpath export that keeps the code out of the web bundles, exports `streamerBotEventsMapSchema`, the one schema for the `GetEvents` events map. It checks the source and per-source counts from `streamerBotCatalogLimits` before it reads any event type, then requires every source key and event type to be a safe identity: non-empty, at most 120 characters, with no control characters. A raw identity must also have no surrounding whitespace, because the shared identity schema trims and trimming would rename an event or merge two sources. An own `__proto__` key is refused, because Zod's record parser would drop it without validating it. `isStreamerBotCatalogBoundsError` tells an over-bound map apart from a malformed one.
- The protocol client parses `GetEvents` with that schema. It keeps its two messages: "Streamer.bot events response exceeded the catalog bounds" and "Streamer.bot events response was invalid".
- A source that advertises no event types is accepted. The management catalog leaves it out, because nothing can be subscribed from it. Before this change, such a source made the catalog page fail; after it, refusing it at the client would also have stopped event intake.
- The provider management service no longer parses the catalog it builds. `StreamerBotSubscriptionCatalogInvalidError` is removed, and so is the forwarding fallback that caught it. A refused catalog now reaches the service as the client's `StreamerBotProtocolError`.
- The subscription routes keep their response parse. The TypeScript catalog type does not carry the identity and count bounds, so that parse is the last check before the response. `STREAMERBOT_PROTOCOL_ERROR` still maps to `502 STREAMERBOT_SUBSCRIPTION_CATALOG_INVALID` with the same message.

## Capabilities

### Modified Capabilities

- `streamerbot-protocol-client`: the `GetEvents` catalog is validated against the shared core schema, including safe identities.

## Impact

- `packages/core/src/management/streamerbot-catalog.ts` (new, subpath `@stream-jams/core/streamerbot-catalog`, aliased in `vitest.config.ts`): the schema and predicate. `contracts.ts` exports `safeStreamerBotIdentitySchema` for it.
- `apps/server/src/modules/streamerbot/streamerbot-client.ts`, `apps/server/src/modules/providers/provider-management-service.ts` and `apps/server/src/http/routes/streamerbot-subscriptions.ts`, with their tests.
- No change to HTTP status codes, error codes or messages, the database or the UI.
- Runtime: a `GetEvents` response with an unsafe identity now fails like an over-bound catalog. The client reports a protocol error, and the event source does not subscribe until a valid catalog arrives.
