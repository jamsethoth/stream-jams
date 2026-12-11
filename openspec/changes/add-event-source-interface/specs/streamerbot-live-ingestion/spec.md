## MODIFIED Requirements

### Requirement: Supported Event Discovery And Subscription

The runtime SHALL discover Streamer.bot event categories and subscribe only to the supported Twitch parity event names using the exact discovered category key.

#### Scenario: Twitch category uses different casing

- **WHEN** `GetEvents` returns a category key whose case-insensitive value is `twitch`
- **THEN** the runtime subscribes using the exact returned key
- **AND** it requests only available names from `Follow`, `Sub`, `ReSub`, `Cheer`, `Raid`, and `RewardRedemption`

#### Scenario: Supported event name is unavailable

- **WHEN** the discovered Twitch category omits one or more supported event names
- **THEN** the runtime subscribes to the available supported names
- **AND** the runtime stays connected and ready, and the event source shows a warning with a safe message naming the missing event types

#### Scenario: Reconnect restores subscriptions

- **WHEN** the Streamer.bot socket reconnects after an unexpected close
- **THEN** the existing protocol client restores the selected subscriptions
- **AND** intake resumes without a provider reconfiguration

### Requirement: Streamer.bot Runtime Diagnostics

The diagnostics workspace SHALL expose Streamer.bot live runtime state separately from last validation state. A rejected event SHALL NOT change the runtime state; rejected events are recorded in Diagnostics with a reference ID.

#### Scenario: Streamer.bot runtime is healthy

- **WHEN** the active Streamer.bot client is connected and all supported subscriptions are active
- **THEN** diagnostics reports the Streamer.bot runtime as ready

#### Scenario: Streamer.bot runtime fails

- **WHEN** connection, authentication, secret retrieval, discovery or subscription fails
- **THEN** diagnostics reports a degraded state
- **AND** it provides a safe human-readable message without password, authentication hash, secret reference, or raw provider payload

#### Scenario: A Streamer.bot event fails normalization

- **WHEN** the connected Streamer.bot client delivers an event that cannot be normalized
- **THEN** diagnostics keeps reporting the Streamer.bot runtime as ready
- **AND** the rejection is recorded in Diagnostics with a safe message and reference ID and without the raw provider payload
- **AND** it counts toward the source's rejected-event warning

#### Scenario: A Streamer.bot event arrives with an invalid envelope

- **WHEN** the connected Streamer.bot client receives an event-shaped message whose envelope is invalid, such as one without a data object
- **THEN** the connection and live status stay as they were
- **AND** the rejection is recorded in Diagnostics with a safe message, the source and type when present, and a reference ID, without the raw message
- **AND** it counts toward the source's rejected-event warning
