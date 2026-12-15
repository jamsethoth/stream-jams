# Tasks

## 1. Core

- [x] 1.1 Add `streamerBotEventsMapSchema`: count bounds from `streamerBotCatalogLimits`, checked before any event type is read, then a record of safe identities that allows an empty source.
- [x] 1.2 Add `isStreamerBotCatalogBoundsError` so callers can tell an over-bound map from a malformed one.
- [x] 1.3 Refuse raw identities with surrounding whitespace and an own `__proto__` key (Codex review of #248).
- [x] 1.4 Keep the schema in a server-only subpath module so the web bundles stay within their gzip budgets (operator 183.33 / 183.50 KiB).

## 2. Server

- [x] 2.1 Replace the client's hand-written `parseEventsMap` with the core schema, keeping the "exceeded the catalog bounds" and "was invalid" messages.
- [x] 2.2 Remove the provider management service's catalog `safeParse`, `StreamerBotSubscriptionCatalogInvalidError` and the forwarding fallback that caught it; leave empty sources out of the listed catalog.
- [x] 2.3 Remove the route's dead `STREAMERBOT_SUBSCRIPTION_CATALOG_INVALID` error case; keep the response parse and the `STREAMERBOT_PROTOCOL_ERROR` mapping to `502 STREAMERBOT_SUBSCRIPTION_CATALOG_INVALID`.

## 3. Tests

- [x] 3.1 Client: control characters in an event type or source key, an identity over 120 characters, a non-string event type, an array map, a trailing tab, a leading newline in a source key, surrounding spaces that would merge two sources and a JSON `__proto__` source are refused as "was invalid", over the socket too; an over-bound map with invalid identities reports the bounds; an empty source is accepted. The existing bound tests are unchanged, including the no-reads check.
- [x] 3.2 Service: a refused catalog propagates from list and save without applying or saving subscriptions, and forwarding still saves with the catalog unavailable; an empty source is left out of the listed catalog.
- [x] 3.3 Route: a bounds protocol error maps to the logged 502; a catalog that fails the response contract answers 502 without echoing it.

## 4. Verification

- [x] 4.1 `corepack pnpm lint`, `corepack pnpm typecheck`, affected tests, `corepack pnpm build` (route bundle budgets) and `corepack pnpm test` (web timeouts under shared machine load pass when rerun alone).
- [x] 4.2 Live check on the dev instance through the dev Streamer.bot relay: the real 1.0.7 catalog loads, and an oversize frame is refused and recovered.
