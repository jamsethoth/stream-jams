## Context

Terms follow `GLOSSARY.md`: provider, registration, event source, intake, event bus, consumer, manual event.

Current state on `origin/main` (351bd83e):

- `EventIngestionService` validates, dedupes redeliveries, publishes to the event bus and records rejections. It also normalizes Twitch EventSub notifications and keeps one `#status` (state, counts, last error) for all callers.
- `StreamerBotRuntimeService` normalizes its own events, calls the shared module, and tracks its own intake problem from each returned result (`#ingestionIssue`), clearing it on the next accepted event and on sync or disconnect.
- `TwitchEventSubRuntimeService.getStatus()` reads the shared status instead. That is the crosstalk.
- Outside the two sources, callers read four status fields only: state, last error time, message, reference ID (Diagnostics provider list, Home's event-source view, the backup service's intake-active check). The counts are served only by the Twitch EventSub status route; the web app does not read them.
- `syncEventSourceRuntimes` takes two differently shaped runtimes (`connectStoredAccount`/`disconnect` and `syncActiveRegistration`). Runtime composition branches on kind for Diagnostics status, Home's view, the intake-active check, shutdown, and the intake gate.

Decisions below were made with the maintainer on 2026-12-09.

## Goals / Non-Goals

**Goals:**

- An event source's status reflects only its own intake.
- One interface that both event sources satisfy, so the coordinator and composition treat them uniformly.
- Tests cross the same interface as callers.

**Non-Goals:**

- Sharing reconnect or backoff code between the two clients. The skeletons are similar but the protocols differ.
- Twitch authorization refresh, hourly token validation, and the Twitch account connection that Videos and the reward catalog use. They stay Twitch-specific.
- Public routes and response shapes, the event bus, the journal, and the `ingestProvider` event field.
- An escalation threshold that turns a high rejection rate into an error.
- Manual events. They are not an event source and stay outside the interface.
- A module registry or loader. The event sources are a plain list built in runtime composition.

## Decisions

1. **The shared intake module keeps no status; each event source counts its own outcomes from the result each intake call returns.** Streamer.bot already works this way, so Twitch copies an existing pattern. Alternative considered: keep the status in the shared module, keyed by source kind. Rejected: it keeps source-specific state in the source-agnostic module and leaves two patterns.

2. **Pull request 1 only: one clearing rule for the interim degraded state.** An intake problem clears on that source's next accepted event, or when Stream Jams next connects or disconnects the source; a duplicate or an automatic socket reconnect does not clear it. This is Streamer.bot's rule today. Decision 10 removes the degraded state, so this rule only governs the period between pull requests 1 and 3.

3. **The interface sits at the source kind, not at each registration.** At most one registration per kind is active, and both runtimes already keep "their" active registration connected. It has three operations: bring in line with the active registration, disconnect, and status.

4. **The common status has two parts: the connection (state, last error time, message, reference ID) and an intake summary (accepted, duplicate and rejected counts, and the last rejection's time, message and reference ID).** Pull request 2 adds only the connection part, because nothing reads the intake summary until pull request 3's warning notice; pull request 3 adds the summary and stops deriving any state from it. Twitch's session ID and subscription list stay on its own status, served by the existing route. This supersedes the earlier choice to give Streamer.bot no counts, which the warning notice now needs.

5. **Twitch normalization moves into the Twitch event source.** The shared intake module then accepts only already-normalized events and Streamer.bot external triggers, and no longer imports from the Twitch module. Twitch's "find the active registration, then connect or disconnect" step moves from the coordinator into the Twitch event source. The maintenance gate and Twitch's "ignore notifications when no Twitch registration is active" check move out of inline closures in runtime composition into the wiring each event source receives.

6. **The coordinator stays as a loop** that keeps its rule: one source failing never starts or stops another (`Promise.allSettled`, first failure rethrown).

7. **Renames are one mechanical commit.** `TwitchEventSubRuntimeService` and `StreamerBotRuntimeService` become event-source modules; `EventIngestionService` becomes the event intake module. Diagnostic codes written to logs (`EVENT_INGESTION_FAILED` and the like) and user-visible messages are not renamed, because log readers and tests outside this change match them.

8. **Tests.** One behaviour test for the interface runs against both adapters using the fake sockets the existing tests use, plus a regression test that a rejected Streamer.bot event leaves a connected Twitch source healthy. Tests that assert the shared status are replaced by these.

9. **Three pull requests.** The first is the per-source fix (decisions 1 and 2) with its failing test. The second is behaviour-preserving (decisions 3 to 8). The third is decision 10.

10. **Live status reflects only the connection; rejected events are a warning, not an error.** Maintainer decision, 2026-12-09. A rejected event is about one event's content: reconnecting does not fix it, so showing it as `Error` with "reconnect it" advice is not actionable. Rejected events stay in Diagnostics, Event intake (the equivalent of GitHub's Recent Deliveries or a dead-letter queue), and the event source shows a warning notice with the count, the last one's time and an `Open diagnostics` link. Research basis: Kafka Connect keeps a task `RUNNING` while it skips and counts bad records; Prometheus separates `up` from application error counters; OpenShift keeps `Available` and `Degraded` independent; GitHub and Stripe list failed deliveries per endpoint; AWS alarms on dead-letter queue depth; Home Assistant marks an entity unavailable only when the device can't be reached and puts user-actionable problems in Repairs. No escalation threshold for a high rejection rate for now; revisit if a payload-format change ever goes unnoticed.

## Risks / Trade-offs

- [Something outside the repo polls the Twitch EventSub status route and depends on the mixed counts] → Not checked. The route's shape is unchanged; only the values become Twitch-only. Stated in the pull request.
- [Twitch intake problems now clear on reconnect, so a problem is visible for less time] → The rejection is still recorded in Diagnostics event intake with its reference ID, which is the durable record.
- [Every event is rejected after a provider changes its payload format, and the user only sees a warning] → The warning count keeps growing and links to Diagnostics; add an escalation threshold if this happens in practice.
- [Between pull requests 1 and 3 a rejected event still shows as `Error` on the rejecting source] → Same as Streamer.bot's behaviour today; pull request 3 removes it.
- [The rename commit touches large tests, including the 2,710-line composition smoke test] → Kept as its own commit with no logic changes so it reviews as a rename.
- [`add-event-source-maintenance` may start in parallel] → This change lands first by maintainer decision; that change's impact list is unchanged but its coordinator edits target the loop.
