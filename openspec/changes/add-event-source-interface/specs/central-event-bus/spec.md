## ADDED Requirements

### Requirement: Each Event Source Reports Only Its Own Intake
The system SHALL derive each event source's status, intake counts and intake problem only from events that source delivered. An intake rejection SHALL mark only the delivering event source as degraded, with that rejection's safe message and reference ID. An event source's intake problem SHALL clear when that source next has an event accepted, or when Stream Jams next connects or disconnects that source (for example after its registration changes), and SHALL NOT clear because of a duplicate or because of another source's intake. An automatic socket reconnect SHALL NOT clear it.

#### Scenario: A rejected Streamer.bot event leaves Twitch healthy
- **WHEN** Twitch and Streamer.bot are both connected and an event delivered by Streamer.bot is rejected at intake
- **THEN** the Streamer.bot event source is degraded with that rejection's message and reference ID
- **AND** the Twitch event source stays healthy with no message, and its rejected count is unchanged

#### Scenario: Counts are per source
- **WHEN** Streamer.bot has events accepted, merged as duplicates or rejected
- **THEN** the Twitch event source's accepted, duplicate and rejected counts do not change

#### Scenario: The next accepted event clears the problem
- **WHEN** an event source is degraded by an intake rejection and its next event is accepted
- **THEN** that event source is healthy again with no message

#### Scenario: Connecting the source again clears the problem
- **WHEN** an event source is degraded by an intake rejection and Stream Jams connects it again
- **THEN** that event source reports its connection state with no intake message

#### Scenario: An automatic reconnect does not clear the problem
- **WHEN** an event source is degraded by an intake rejection and its connection drops and reconnects on its own
- **THEN** that event source is degraded again with the same message and reference ID once it is connected

#### Scenario: A duplicate does not clear the problem
- **WHEN** an event source is degraded by an intake rejection and its next delivery is a duplicate
- **THEN** that event source stays degraded
