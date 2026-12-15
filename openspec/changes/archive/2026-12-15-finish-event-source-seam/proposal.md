# Proposal: Finish The Event Source Seam

## Why

The event source interface (PRs #222 to #230) gave Twitch and Streamer.bot one shape for status and warnings, but left four seams half done. The 2026-12-14 architecture review (candidate N2) found them; the maintainer approved N2 on 2026-12-14, before the unified chat work (BL-080) adds a third event source.

- Each source carried its own copy of intake tracking: the rejected-event count, the last rejection and the guard that ignores an event from an earlier connection. The copies had already drifted (`referenceId` was `string | null` in one, `string` in the other).
- Composition routed Twitch notifications itself (an active-registration check and the maintenance gate around `handleNotification`), while Streamer.bot got an intake adapter with the gate inside it.
- `toEventSourceRuntimeError` chose the "Reconnect Twitch" next step by comparing the status message to a Twitch sentence that `twitch-event-source.ts` also wrote.
- The warnings type was defined in the server and again in core, and composition copied `missingEventTypes` to bridge them.

## What Changes

- `EventIntakeTracker` (`apps/server/src/modules/events/event-intake-tracker.ts`) records intake outcomes, resets when Stream Jams connects or disconnects the source, ignores an outcome from an earlier connection and reports warnings. Both sources use it.
- Both sources take one `EventSourceIntake`: `run(work)` hands `work` event intake under the maintenance gate. Each source does its own routing: Twitch now checks for an active registration and enters the gate itself.
- `EventSourceStatus` has an optional `reason`. Twitch sets `authorization-update-required` when its scopes need an update; composition reads the reason instead of the message. A diagnostics-logging fallback that replaces the message drops the reason with it.
- The server's `EventSourceWarnings` is core's type; composition passes warnings through unchanged.
- The shared event source contract test now covers warnings resetting on connect and disconnect, a rejection from a stale connection being ignored, and the structured reason (Twitch only, as Streamer.bot has no authorization of its own).

What users see does not change: management copy, live status, warnings and Diagnostics stay as they were. A maintenance refusal still is not a Twitch intake outcome and still counts as a rejected Streamer.bot event.

## Out Of Scope

- `event-source-runtime-coordinator.ts` and route error mapping (owned by the candidate-5 session).
- Merging `writeStreamerBotEventSourceDiagnostic` and `writeEventSourceFailureDiagnostic`: their entries differ (levels and upstream source/type against codes and Twitch subscription context), so a merge would only move the branching.

## Impact

- `apps/server/src/modules/events/{event-source,event-intake-tracker,event-source.contract}.ts`, `apps/server/src/modules/twitch/twitch-event-source.ts`, `apps/server/src/modules/streamerbot/streamerbot-event-source.ts`, `apps/server/src/runtime/runtime-composition.ts` and their tests.
