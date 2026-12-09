## Why

Twitch and Streamer.bot both deliver events through one shared intake module that keeps a single status and one set of counts. The Twitch event source reports that shared status as its own whenever Twitch is connected (`twitch-eventsub-runtime-service.ts`, `getStatus`), so a rejected Streamer.bot event shows Twitch as degraded with Streamer.bot's message, and Twitch's accepted, duplicate and rejected counts include Streamer.bot's. The cause is structural: the two event sources share no interface, so runtime composition wires each one by hand and branches on the source kind in five places. The 2026-12-09 architecture review found this, and the maintainer chose to fix it before `add-event-source-maintenance` edits the same code.

## What Changes

- Each event source reports only its own intake: its own counts and its own intake problem. The shared intake module keeps no status.
- One rule for when an intake problem clears, for both sources: on that source's next accepted event, or when Stream Jams next connects or disconnects that source. Today a Twitch intake problem survives being connected again.
- One event-source interface (bring in line with the active registration, disconnect, status) that the Twitch and Streamer.bot event sources both satisfy. The coordinator and the kind-branches in runtime composition become loops over event sources.
- Twitch normalization moves from the shared intake module into the Twitch event source, where Streamer.bot's already is.
- Code names follow `GLOSSARY.md`: the two runtime services become "event source" modules and "ingestion" becomes "intake". The `ingestProvider` field on events is unchanged.
- No public route, response shape, database schema, event bus or journal behaviour changes. The Twitch EventSub status route keeps its shape; its counts and intake problem become Twitch-only.

Delivered as two pull requests: the status fix first, then the behaviour-preserving interface and renames.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `central-event-bus`: adds a requirement that each event source's status reflects only its own intake, with one clearing rule.

## Impact

- `apps/server/src/modules/events/event-ingestion-service.ts` (status removed; renamed to intake), `apps/server/src/modules/twitch/twitch-eventsub-runtime-service.ts`, `apps/server/src/modules/streamerbot/streamerbot-runtime-service.ts`, `apps/server/src/runtime/event-source-runtime-coordinator.ts`, `apps/server/src/runtime/runtime-composition.ts`, and their tests.
- `add-event-source-maintenance` (not yet implemented) lists the coordinator in its impact; it will build on the interface.
- No dependency, migration, backup or web changes.
