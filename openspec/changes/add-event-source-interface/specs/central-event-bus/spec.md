## ADDED Requirements

### Requirement: Each Event Source Reports Only Its Own Intake
The system SHALL keep each event source's intake outcomes (accepted, duplicate and rejected counts, and its most recent rejection's time, safe message and reference ID) separate from every other source's, and SHALL derive them only from events that source delivered.

#### Scenario: A rejected Streamer.bot event does not touch Twitch
- **WHEN** Twitch and Streamer.bot are both connected and an event delivered by Streamer.bot is rejected at intake
- **THEN** Streamer.bot's rejected count and most recent rejection change
- **AND** Twitch's counts and most recent rejection do not change

#### Scenario: Counts are per source
- **WHEN** Streamer.bot has events accepted, merged as duplicates or rejected
- **THEN** the Twitch event source's accepted, duplicate and rejected counts do not change

### Requirement: Live Status Reflects Only The Connection
An event source's live status SHALL be derived only from the state of its connection and its setup (credentials, authorization, secret retrieval, connection and subscription requests). A rejected event, or an event the provider does not offer, SHALL NOT change the live status of any event source, and SHALL NOT make Diagnostics report any event source as degraded.

#### Scenario: A rejected event leaves the source healthy
- **WHEN** an event source is connected and one of its events is rejected at intake
- **THEN** its live status stays `Healthy`
- **AND** the rejection remains listed in Diagnostics, Event intake, with its reference ID

#### Scenario: A failing connection is still an error
- **WHEN** an event source's connection or authorization fails
- **THEN** its live status is `Error` with the connection failure's cause, next step and reference ID
