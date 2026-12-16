## ADDED Requirements

### Requirement: Browser Speech Follows Its Alert
A browser source SHALL stop an alert's browser speech, whether it is being spoken or waiting, when that alert is skipped or stopped. It SHALL let the speech finish when the alert ends normally. Stopping one alert's speech SHALL NOT stop or drop another alert's speech. Muting alerts SHALL cancel all browser speech in the source, including speech whose alert has already ended. A browser source that loses its connection SHALL cancel its browser speech when it becomes transparent. Cancelled speech SHALL NOT start again.

#### Scenario: Alert is skipped while speaking
- **WHEN** an alert is skipped, or stopped because the Alerts module is disabled, while its browser speech is being spoken
- **THEN** the speech stops at once

#### Scenario: Alert ends while speaking
- **WHEN** an alert reaches its normal end while its browser speech is still being spoken
- **THEN** the speech finishes

#### Scenario: Another alert's speech is waiting
- **WHEN** an alert is stopped while its speech is being spoken and another alert's speech waits behind it
- **THEN** the other alert's speech starts

#### Scenario: The stopped alert's speech is waiting
- **WHEN** an alert is stopped while its speech waits behind speech from an alert that ended normally
- **THEN** the speech being spoken goes on
- **AND** the stopped alert's speech never starts

#### Scenario: Alerts are muted after an alert ended
- **WHEN** alerts are muted while speech from an alert that ended normally is still being spoken
- **THEN** the speech stops and does not start again when alerts are unmuted

#### Scenario: Connection is lost while speaking
- **WHEN** the browser source loses its connection to the local service while an alert's speech is being spoken
- **THEN** the speech stops when the source becomes transparent

#### Scenario: Browser has no speech support
- **WHEN** an alert with browser speech plays in a browser without speech synthesis
- **THEN** the alert's other layers play, stop and end as usual
