## ADDED Requirements

### Requirement: Event Source Warnings Are Separate From Live Status
The Event sources page SHALL show problems that do not stop an event source's connection, namely rejected events and events the provider does not offer, as warnings beside its live status, never as `Error`.

#### Scenario: Rejected events show as a warning
- **WHEN** an event source in use has rejected events since Stream Jams last connected it
- **THEN** its row shows a warning marker beside its live status, which stays `Healthy` while the connection is healthy
- **AND** selecting the source shows a warning notice with the number of rejected events, the time of the last one and an `Open diagnostics` link filtered to its reference ID

#### Scenario: The rejected-event count resets when Stream Jams connects the source
- **WHEN** the user reconnects or deactivates the source, or Stream Jams restarts
- **THEN** the count starts again from zero and the warning disappears until the next rejected event
- **AND** an automatic socket reconnect does not reset the count

#### Scenario: Missing provider events show as a warning
- **WHEN** a connected event source does not offer one or more events that Stream Jams subscribes to
- **THEN** its row shows a warning marker beside its live status
- **AND** selecting the source shows a warning notice naming the missing events

#### Scenario: Home does not show event-source warnings
- **WHEN** an event source has only warnings and a healthy connection
- **THEN** Home does not report a problem for that source
