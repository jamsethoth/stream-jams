# Proposal: One Event Bus Consumer Per Module

## Why

`EventPipeline` was the Alerts consumer and also built the Screen Effects and Timers consumers from optional sinks and error callbacks. Reading how Timers reacts to an event meant reading the Alerts file, and a missing sink would have silently reported `no-match`. Videos already owns its consumer. This is the second and last PR of architecture candidate 6, approved by the maintainer on 2026-12-15.

## What Changes

- `modules/events/event-pipeline.ts` becomes `modules/alerts/alerts-bus-consumer.ts` and handles Alerts only.
- `modules/screen-effects/screen-effects-bus-consumer.ts` and `modules/timers/timers-bus-consumer.ts` are new. Their admission, playback and error-report dependencies are required.
- Runtime composition registers each consumer directly, in the same order as before.

## Behaviour That Stays

Pinned by `apps/server/src/runtime/runtime-event-consumers.test.ts`, which was written against the old code and passes unchanged on the new code.

| | Alerts | Screen Effects | Timers |
| --- | --- | --- | --- |
| Persisted name, in registration order | `alerts` | `screen-effects` | `timers` |
| Attempts | 1 | 1 | 1 |
| `admitted` when | an alert was queued | an effect was queued | a rule matched |
| A failure | is thrown, so the bus journals it with a reference ID | is logged by the module and recorded as `failed` without a reference | is logged by the module and recorded as `failed` without a reference |
| A failing error report | does not apply | is swallowed | reaches the bus |
| Shutdown | a delivery under way is recorded before storage closes | same | same |

`twitch-data-sources` and `videos` follow in the same positions. Log messages, components, sources, correlation IDs and stored ID prefixes are the same.

## Impact

- `apps/server` only. No schema, config, HTTP, WebSocket or visible change, and no new bus option.
