## Why

Twitch and Streamer.bot both deliver events through one shared intake module that keeps a single status and one set of counts. The Twitch event source reports that shared status as its own whenever Twitch is connected (`twitch-eventsub-runtime-service.ts`, `getStatus`), so a rejected Streamer.bot event shows Twitch as degraded with Streamer.bot's message, and Twitch's accepted, duplicate and rejected counts include Streamer.bot's. The cause is structural: the two event sources share no interface, so runtime composition wires each one by hand and branches on the source kind in five places. The 2026-12-09 architecture review found this, and the maintainer chose to fix it before `add-event-source-maintenance` edits the same code.

## What Changes

- Each event source reports only its own intake: its own counts and its own intake problem. The shared intake module keeps no status.
- One rule for when an intake problem clears, for both sources: on that source's next accepted event, or when Stream Jams next connects or disconnects that source. Today a Twitch intake problem survives being connected again.
- One event-source interface (bring in line with the active registration, disconnect, status) that the Twitch and Streamer.bot event sources both satisfy. The coordinator and the kind-branches in runtime composition become loops over event sources.
- Twitch normalization moves from the shared intake module into the Twitch event source, where Streamer.bot's already is.
- Code names follow `GLOSSARY.md`: the two runtime services become "event source" modules and "ingestion" becomes "intake". The `ingestProvider` field on events is unchanged.
- A rejected event stops being shown as a connection problem. Live status (Starting, Healthy, Reconnecting, Error) and the Diagnostics runtime state come only from the connection and its setup. Rejected events stay listed in Diagnostics, Event intake, and the event source shows a warning notice with their count since Stream Jams last connected it, the time of the last one and a link to Diagnostics. Events a provider does not offer (for example an older Streamer.bot) become a warning the same way. Home shows neither. Decided by the maintainer on 2026-12-09, after research showed that Kafka Connect, Prometheus, OpenShift, GitHub and Stripe webhooks, AWS dead-letter queues and Home Assistant all keep connection health separate from per-message failures.
- No database schema, event bus or journal behaviour changes. The Twitch EventSub status route keeps its shape; its counts become Twitch-only. Management provider views gain the intake summary needed for the warning notice.

Delivered as three pull requests: the per-source status fix, then the behaviour-preserving interface and renames (whose status separates connection state from the intake summary), then the live-status and warning-notice change in server and web.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `central-event-bus`: adds requirements that each event source keeps only its own intake outcomes, and that live status reflects only the connection.
- `streamerbot-live-ingestion`: a normalization failure, or a supported event Streamer.bot does not offer, no longer makes the Streamer.bot runtime degraded.
- `streamerbot-event-source`: a required expanded event Streamer.bot does not offer becomes a warning, not a degraded runtime.
- `management-ui-ux`: event-source warnings (rejected events since Stream Jams last connected the source, and missing provider events) shown beside live status, never as `Error`; Home ignores them.

## Impact

- `apps/server/src/modules/events/event-ingestion-service.ts` (status removed; renamed to intake), `apps/server/src/modules/twitch/twitch-eventsub-runtime-service.ts`, `apps/server/src/modules/streamerbot/streamerbot-runtime-service.ts`, `apps/server/src/runtime/event-source-runtime-coordinator.ts`, `apps/server/src/runtime/runtime-composition.ts`, and their tests.
- `add-event-source-maintenance` (not yet implemented) lists the coordinator in its impact; it will build on the interface.
- Pull request 3: `packages/core/src/management/contracts.ts` (provider view intake summary), `apps/web/src/management/providers/ProviderPage.tsx`, stories and Playwright coverage.
- No dependency, migration or backup changes.
