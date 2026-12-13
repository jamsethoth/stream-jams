## ADDED Requirements

### Requirement: Bounded Streamer.bot Messages

The protocol client SHALL refuse Streamer.bot messages larger than 1 MiB, and SHALL reject a `GetEvents` catalog that exceeds the shared catalog bounds before copying it.

#### Scenario: Oversized frame is refused

- **WHEN** Streamer.bot sends a frame whose payload, or decompressed payload, exceeds 1 MiB
- **THEN** the socket closes with code 1009
- **AND** pending requests are rejected and status reports the WebSocket error without the payload
- **AND** the client schedules a reconnect using the next configured bounded backoff delay

#### Scenario: Over-bound catalog is rejected while parsing

- **WHEN** a `GetEvents` response has more than 100 sources, or more than 500 event types in one source
- **THEN** the request is rejected as a protocol error before any event type is read or copied

#### Scenario: Realistic catalog still loads

- **WHEN** a `GetEvents` response the size of Streamer.bot 1.0.7's catalog arrives, compressed or not
- **THEN** the client resolves it unchanged
