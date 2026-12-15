## MODIFIED Requirements

### Requirement: Each Event Source Reports Only Its Own Intake
The system SHALL keep each event source's intake outcomes (accepted, duplicate and rejected counts, and its most recent rejection's time, safe message and reference ID) separate from every other source's, and SHALL derive them only from events that source delivered. An event SHALL count only toward the connection it arrived on: when Stream Jams connects or disconnects the source while an event is still in intake, that event's outcome SHALL NOT be counted.

#### Scenario: A rejected Streamer.bot event does not touch Twitch
- **WHEN** Twitch and Streamer.bot are both connected and an event delivered by Streamer.bot is rejected at intake
- **THEN** Streamer.bot's rejected count and most recent rejection change
- **AND** Twitch's counts and most recent rejection do not change

#### Scenario: Counts are per source
- **WHEN** Streamer.bot has events accepted, merged as duplicates or rejected
- **THEN** the Twitch event source's accepted, duplicate and rejected counts do not change

#### Scenario: A rejection from an earlier connection is not counted
- **WHEN** an event is still in intake while Stream Jams disconnects the source and connects it again, and intake then rejects it
- **THEN** the source's rejected-event count stays at zero
- **AND** the next rejected event counts as one

### Requirement: Live Status Reflects Only The Connection
An event source's live status SHALL be derived only from the state of its connection and its setup (credentials, authorization, secret retrieval, connection and subscription requests). A rejected event, or an event the provider does not offer, SHALL NOT change the live status of any event source, and SHALL NOT make Diagnostics report any event source as degraded. When an error has a reason that calls for a specific next step, the event source SHALL report that reason with its status, and management SHALL choose the next step from the reason, not from the message text.

#### Scenario: A rejected event leaves the source healthy
- **WHEN** an event source is connected and one of its events is rejected at intake
- **THEN** its live status stays `Healthy`
- **AND** the rejection remains recorded in Diagnostics with its reference ID

#### Scenario: A failing connection is still an error
- **WHEN** an event source's connection or authorization fails
- **THEN** its live status is `Error` with the connection failure's cause, next step and reference ID

#### Scenario: Twitch needs an authorization update
- **WHEN** the connected Twitch account lacks scopes that Twitch event intake now needs
- **THEN** Twitch's live status is `Error` with the reason `authorization-update-required`
- **AND** its next step is "Reconnect Twitch to grant the added event permissions."
