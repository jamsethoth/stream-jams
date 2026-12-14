## MODIFIED Requirements

### Requirement: Bounded Streamer.bot Messages

The protocol client SHALL refuse Streamer.bot messages larger than 1 MiB. It SHALL parse a `GetEvents` catalog with the shared core events-map schema: a catalog over the shared catalog bounds is rejected before it is copied, and a catalog with an unsafe identity is rejected as invalid.

#### Scenario: Oversized frame is refused

- **WHEN** Streamer.bot sends a frame whose payload, or decompressed payload, exceeds 1 MiB
- **THEN** the socket closes with code 1009
- **AND** pending requests are rejected and status reports the WebSocket error without the payload
- **AND** the client schedules a reconnect using the next configured bounded backoff delay

#### Scenario: Over-bound catalog is rejected while parsing

- **WHEN** a `GetEvents` response has more than 100 sources, or more than 500 event types in one source
- **THEN** the request is rejected as a protocol error before any event type is read or copied
- **AND** the error says the response exceeded the catalog bounds, even if its identities are also invalid

#### Scenario: Unsafe identity is rejected while parsing

- **WHEN** a `GetEvents` response has a source key or event type that is empty, longer than 120 characters, not a string, starts or ends with whitespace or contains a control character; or it has an own `__proto__` key; or the events value is not an object map
- **THEN** the request is rejected as a protocol error saying the events response was invalid
- **AND** no identity is trimmed, merged with another or dropped before it is checked

#### Scenario: Empty source is accepted

- **WHEN** a `GetEvents` response has a source with no event types
- **THEN** the client resolves the catalog with that source
- **AND** the management subscription catalog leaves that source out of its listed sources

#### Scenario: Realistic catalog still loads

- **WHEN** a `GetEvents` response the size of Streamer.bot 1.0.7's catalog arrives, compressed or not
- **THEN** the client resolves it unchanged
