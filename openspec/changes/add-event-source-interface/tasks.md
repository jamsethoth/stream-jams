## 1. Pull request 1: each event source owns its intake status

- [x] 1.1 Add a failing regression test: with Twitch connected, a rejected event that Twitch did not deliver leaves the Twitch status healthy and its counts unchanged
- [x] 1.2 Add Twitch tests for the clearing rule: next accepted event clears, connecting again clears, duplicate does not
- [x] 1.3 Make the Twitch event source count outcomes and track its intake problem from each returned intake result
- [x] 1.4 Remove the status from the shared intake module and from its tests; replace shared-status assertions with per-source ones
- [x] 1.5 Confirm the Twitch EventSub status route keeps its response shape (existing route test)
- [x] 1.6 Run lint, typecheck and the server test suite
- [ ] 1.7 Rebuild, restart and check the provider screen and Diagnostics against the live service (needs a connected Twitch account and a rejected Streamer.bot event)

## 2. Pull request 2: event-source interface (no behaviour change)

- [ ] 2.1 Add the event-source interface (bring in line with the active registration, disconnect, status with a connection part and an intake summary part); still derive today's degraded state from the intake summary
- [ ] 2.1a Give the Streamer.bot event source an intake summary (counts and last rejection) like Twitch's
- [ ] 2.2 Make the Twitch event source satisfy it: move the "active registration, then connect or disconnect" step out of the coordinator
- [ ] 2.3 Make the Streamer.bot event source satisfy it
- [ ] 2.4 Move Twitch normalization from the shared intake module into the Twitch event source; the shared module no longer imports from the Twitch module
- [ ] 2.5 Turn the coordinator into a loop over event sources, keeping "one source failing never stops another"
- [ ] 2.6 Replace the kind-branches in runtime composition (Diagnostics status, Home view, intake-active check, shutdown, intake gate) with loops over the event-source list
- [ ] 2.7 Add one behaviour test for the interface that runs against both adapters with the existing fake sockets
- [ ] 2.8 Rename to glossary terms in one mechanical commit: the two runtime services to event-source modules, ingestion to intake; leave log diagnostic codes, user-visible messages and the `ingestProvider` field unchanged
- [ ] 2.9 Run lint, typecheck, the server test suite and the build; rebuild, restart and verify both sources connect, deliver an event each and show correct status live

## 3. Pull request 3: live status reflects only the connection

- [ ] 3.1 Add failing tests: a rejected event or a missing provider event leaves the source's live status `Healthy` and Diagnostics runtime state ready, for both sources; a failing connection is still `Error`
- [ ] 3.2 Stop deriving any runtime state from the intake summary or from missing provider events (both sources, Diagnostics, Home, provider views)
- [ ] 3.3 Reset the intake summary when Stream Jams connects or disconnects the source, not on an automatic socket reconnect
- [ ] 3.4 Add warnings (rejected-event count, last rejection, missing events) to the management provider view contract
- [ ] 3.5 Show the warning marker on the Event Sources row and the warning notice in the source detail; Home shows nothing; add stories and Playwright coverage
- [ ] 3.6 Run lint, typecheck, tests, build, Storybook gates and Playwright; rebuild, restart and verify live with a rejected Streamer.bot event

## 4. Close out

- [ ] 4.1 Sync the `central-event-bus`, `streamerbot-live-ingestion`, `streamerbot-event-source` and `management-ui-ux` specs and archive this change
- [ ] 4.2 Note in `add-event-source-maintenance` that the coordinator is now a loop over event sources
