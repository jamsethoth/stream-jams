## ADDED Requirements

### Requirement: Disabling Alerts Stops Alert Playback
When the Alerts module is saved as disabled, the system SHALL stop the current alert on every output, record it as skipped and clear every waiting alert. While the module is disabled, the system SHALL NOT queue a live event or a replayed alert. Other modules' playback SHALL be unchanged.

#### Scenario: Module is disabled during an alert
- **WHEN** the Alerts module is disabled while one alert plays and others wait
- **THEN** the current alert is stopped without waiting for its duration or the watchdog, and is recorded as skipped
- **AND** the waiting alerts are removed and none of them starts

#### Scenario: Event is still being prepared
- **WHEN** the module is disabled after a live event was accepted but before its alert is queued
- **THEN** the alert is not queued

#### Scenario: Replay is requested while disabled
- **WHEN** an operator replays a recent alert while the module is disabled
- **THEN** the command fails as no longer available without changing the queue

#### Scenario: Module is enabled again
- **WHEN** the module is enabled after being disabled
- **THEN** the cleared alerts do not return
- **AND** the next matching live event plays normally
