## 1. Bound Streamer.bot messages

- [x] 1.1 Measure the largest real Streamer.bot 1.0.7 message (`GetEvents`: 10,120 bytes)
- [x] 1.2 Add failing tests: oversized raw and compressed frames are refused with 1009 and reconnect through the backoff; an over-bound catalog is rejected before any event type is read; a 1.0.7-sized compressed catalog still loads
- [x] 1.3 Set `maxPayload` on the Node Streamer.bot socket
- [x] 1.4 Move the catalog bounds into `streamerBotCatalogLimits` and check them in `parseEventsMap` before copying
- [x] 1.5 Remove the BL-107 backlog row
- [x] 1.6 Run lint, typecheck and tests
- [x] 1.7 Check live on the dev instance: the source connects with the real catalog, the Screen Effects subscriptions panel loads, and an oversized injected frame is refused and recovers
