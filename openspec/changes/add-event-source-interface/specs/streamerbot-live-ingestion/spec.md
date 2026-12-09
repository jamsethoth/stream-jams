## MODIFIED Requirements

### Requirement: Streamer.bot Runtime Diagnostics

The diagnostics workspace SHALL expose Streamer.bot live runtime state separately from last validation state. A rejected event SHALL NOT change the runtime state; rejected events are listed in Diagnostics, Event intake.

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
- **AND** the rejection is listed in Diagnostics, Event intake, with a safe message and reference ID and without the raw provider payload
