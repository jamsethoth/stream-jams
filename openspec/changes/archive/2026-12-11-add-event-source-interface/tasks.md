## 1. Pull request 1: each event source owns its intake status

- [x] 1.1 Add a failing regression test: with Twitch connected, a rejected event that Twitch did not deliver leaves the Twitch status healthy and its counts unchanged
- [x] 1.2 Add Twitch tests for the clearing rule: next accepted event clears, connecting again clears, duplicate does not
- [x] 1.3 Make the Twitch event source count outcomes and track its intake problem from each returned intake result
- [x] 1.4 Remove the status from the shared intake module and from its tests; replace shared-status assertions with per-source ones
- [x] 1.5 Confirm the Twitch EventSub status route keeps its response shape (existing route test)
- [x] 1.6 Run lint, typecheck and the server test suite
- [x] 1.7 Rebuild, restart and check the provider screen and Diagnostics against the live service (needs a connected Twitch account and a rejected Streamer.bot event)
  - Checked 2026-12-11 on the dev instance with `main` after stream-jams PR #224: a broken Streamer.bot Raid counted 1 rejected on Streamer.bot only, Twitch stayed healthy with 0; the Event sources detail and Diagnostics show the reference.

## 2. Pull request 2: event-source interface (no behaviour change)

- [x] 2.1 Add the event-source interface (bring in line with the active registration, disconnect, status with state, last error time, message, reference ID). The intake summary moves to 3.4, where the warning notice first reads it
- [x] 2.2 Make the Twitch event source satisfy it: move the "active registration, then connect or disconnect" step out of the coordinator
- [x] 2.3 Make the Streamer.bot event source satisfy it
- [x] 2.4 Move Twitch normalization from the shared intake module into the Twitch module; the shared module no longer imports from the Twitch module. A Twitch duplicate is now journaled with its event type instead of a blank label
- [x] 2.5 Turn the coordinator into a loop over event sources, keeping "one source failing never stops another"
- [x] 2.6 Replace the kind-branches in runtime composition (Diagnostics status, Home view, intake-active check, shutdown) with loops over the event-source list. The maintenance gate and Twitch's active-registration check stay in composition: moving the check behind the gate would refuse, rather than ignore, a notification that arrives during maintenance with no Twitch registration active
- [x] 2.7 Add one behaviour test for the interface that runs against both adapters with the existing fake sockets
- [x] 2.8 Rename to glossary terms in one mechanical commit: the two runtime services to event-source modules, ingestion to intake; leave log diagnostic codes, user-visible messages, error names and the `ingestProvider` field unchanged
- [x] 2.9 Run lint, typecheck, the full test suite, the build and the affected end-to-end specs
- [x] 2.10 Rebuild, restart the dev instance and verify both sources connect, deliver an event each and show correct status live
  - Checked 2026-12-11: both healthy; a Streamer.bot Raid and a Twitch follow each reached the event bus and Alerts admitted them.

## 3. Pull request 3: live status reflects only the connection

- [x] 3.1 Tests: a rejected event or a missing provider event leaves the source's live status `Healthy` for both sources; a failing connection is still `Error` (existing tests)
- [x] 3.2 Stop deriving any runtime state from rejected or missing events (both sources, so Diagnostics, Home and provider views follow)
- [x] 3.3 Start the counts again when Stream Jams connects or disconnects the source, not on an automatic socket reconnect
- [x] 3.4 Add `getWarnings()` (rejected-event count, last rejection, missing events) to the event-source interface, give the Streamer.bot source rejection counts, and add `eventSourceWarnings` to the management provider view contract
- [x] 3.5 Show the `Warning` badge on the Event sources row and the warning notices in the source detail; Home shows nothing; stories, unit test and a Playwright spec
- [x] 3.6 Run lint, typecheck, tests, build, Storybook gates and Playwright
- [x] 3.7 Rebuild, restart the dev instance and verify live with a rejected Streamer.bot event (2026-12-09: isolated dev Streamer.bot 1.0.7 behind a local relay that injects frames; a broken Raid and a frame without data each count as rejected, live status stays Healthy, row shows Warning, notice links to the reference in Diagnostics. The live check found that a frame without data set live status to Error and kept it there; fixed in this pull request)

## 4. Close out

- [x] 4.1 Sync the `central-event-bus`, `streamerbot-live-ingestion`, `streamerbot-event-source` and `management-ui-ux` specs and archive this change
- [x] 4.2 Note in `add-event-source-maintenance` that the coordinator is now a loop over event sources
