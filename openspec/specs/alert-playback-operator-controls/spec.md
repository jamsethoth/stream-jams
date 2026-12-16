# Alert Playback Operator Controls Specification

## Purpose

Define the local operator surface, authoritative playback controls, durable safety state, and security and accessibility boundaries for stream-time alert operations.
## Requirements
### Requirement: Playback Operations Use A Separate Operator Surface
The system SHALL provide a local `/operator` surface for stream-time playback operations across registered module queues and SHALL keep alert/effect editing and configuration in management routes.

#### Scenario: Operator surface is opened from management
- **WHEN** an authorized user chooses `Open operator console` from management
- **THEN** ordinary activation navigates the current tab to `/operator` using the existing local management-session bootstrap and authorization boundary
- **AND** the link retains native modified-click and browser-context-menu behavior
- **AND** the operator surface does not copy or persist bearer or CSRF values for cross-tab reuse
- **AND** the operator surface does not show management editing navigation

#### Scenario: Configuration correction is required
- **WHEN** playback state contains an actionable configuration or runtime failure
- **THEN** the operator surface links to the applicable management or filtered Diagnostics route
- **AND** it does not duplicate the configuration workflow

### Requirement: Operator Surface Shows Authoritative Playback State
The operator surface SHALL show the authoritative merged current, queued and recent module occurrences, global safety state and per-module queue pause state while retaining the last known snapshot during temporary refresh failure.

#### Scenario: Playback snapshot is available
- **WHEN** the operator surface loads a playback snapshot
- **THEN** it shows every active module occurrence, merged queued rows by enqueue time/sequence with module queue positions, and replayable recent items by completion time/sequence
- **AND** it identifies each item's module and does not imply a global playback order
- **AND** each row shows an allowlisted normalized summary rather than raw provider metadata

#### Scenario: Playback refresh fails
- **WHEN** a later playback refresh fails after a snapshot has loaded
- **THEN** the last known state remains visible and is marked stale
- **AND** the failure includes a human-readable cause, next step, and reference ID when available

#### Scenario: Operator tab is hidden
- **WHEN** the operator document becomes hidden
- **THEN** periodic polling pauses
- **AND** polling resumes with an immediate refresh when the document becomes visible

### Requirement: Existing Playback Controls Are Directly Operable
Authorized operators SHALL be able to pause or resume all queues or one module queue, mute or unmute Alerts and Effects media audio together or through scoped per-module automation, enable or disable global do-not-disturb, skip an identified current occurrence, remove an identified pending occurrence, clear a named module's pending queue, and replay a known recent occurrence through protected module-qualified commands. These commands SHALL control both browser and local-device playback through one authoritative state without changing TTS routing.

#### Scenario: Reversible playback state is changed
- **WHEN** an operator changes pause, mute, or do-not-disturb state
- **THEN** the returned authoritative snapshot updates the operator surface immediately
- **AND** the persistent status remains visible until the state is reversed
- **AND** queue-pause copy states that current module occurrences continue while held queues wait
- **AND** local device playback follows the same queue-advancement semantics

#### Scenario: Current alert is skipped
- **WHEN** an operator skips the identified current playback item in its owning module
- **THEN** the current item is completed with skipped status
- **AND** every active overlay instruction belonging to that occurrence is removed and its device playback is stopped before the next item in that module is delivered
- **AND** successful normal stop leaves other modules' playback unchanged
- **AND** if device stop is not acknowledged within 2 seconds, the owned audio renderer is destroyed before next delivery and every affected module's audio obligations are explicitly failed and settled
- **AND** the next eligible queued item starts according to existing pause and do-not-disturb rules

#### Scenario: Recent alert is replayed
- **WHEN** an operator replays a known recent item
- **THEN** the runtime enqueues the same resolved module content, selected variant and selected route IDs using existing queue priority semantics and a new playback occurrence ID
- **AND** device bindings are resolved for that new occurrence without retargeting another active occurrence
- **AND** replay of an unknown or expired item fails without mutating the queue
- **AND** missing routes fail closed without selecting replacement outputs

#### Scenario: Alert audio is muted
- **WHEN** an operator mutes alert audio
- **THEN** connected browser sources immediately mute the targeted module audio, enabled video soundtracks and browser speech
- **AND** local device elements immediately receive the same muted state
- **AND** reconnecting browser sources and recreated device players receive the authoritative muted state before new playback
- **AND** remote TTS is not triggered for items that begin while muted

#### Scenario: Alert audio is unmuted
- **WHEN** an operator unmutes alert audio
- **THEN** connected and reconnecting browser sources and local device players receive the authoritative unmuted state for explicit audio and enabled video soundtracks in the targeted modules
- **AND** enabled video soundtracks receive the same unmuted state while visual video elements remain internally muted
- **AND** future items may trigger configured remote TTS normally
- **AND** the system does not claim it can recall speech already handed to an external TTS provider

#### Scenario: Safety state cannot be persisted
- **WHEN** a mute, pause, or do-not-disturb update cannot be persisted
- **THEN** neither the local player nor the browser path applies a different successful state
- **AND** the existing actionable failure is returned

#### Scenario: Module mute remains independent
- **WHEN** Alerts is muted independently
- **THEN** Effects and timer cues remain audible according to their own configuration
- **AND** visuals and queue progression continue
- **AND** the Operator Console identifies the per-module mute policy

#### Scenario: All mute does not retain a hidden master gate
- **WHEN** All is selected for Alerts and Effects
- **THEN** mixed state toggles to both muted and both-muted toggles to both unmuted, including individually muted targets
- **AND** timer cues are unaffected and legacy global mute compatibility is not retained

### Requirement: Playback Safety State Survives Restart
The system SHALL persist paused, muted, and do-not-disturb state as non-secret local configuration and SHALL restore that state before new playback begins after restart.

#### Scenario: Muted runtime restarts
- **WHEN** Stream Jams restarts while muted or in do-not-disturb mode
- **THEN** the restored playback snapshot retains that state
- **AND** the operator surface prominently reports the restored protection

#### Scenario: Safety-state persistence fails
- **WHEN** a playback safety-state command cannot be persisted
- **THEN** the command fails without changing the active runtime state
- **AND** the operator receives an actionable error

#### Scenario: Older configuration is loaded
- **WHEN** configuration has no stored playback safety state
- **THEN** paused, muted, and do-not-disturb default to false
- **AND** no queue or recent playback item is restored

### Requirement: Operator Controls Preserve Local Security And Accessibility
The operator surface and playback commands SHALL retain management authentication, rate limiting, redaction, keyboard access, visible focus, and semantic status announcements.

#### Scenario: Unauthenticated control is attempted
- **WHEN** a request without a valid local management session attempts a playback command
- **THEN** the request is rejected before playback state is read or changed

#### Scenario: Keyboard operator changes playback state
- **WHEN** an operator reaches a playback control using the keyboard and activates it
- **THEN** focus remains predictable
- **AND** the changed state or failure is announced through an accessible status region

### Requirement: Destructive Queue Confirmation Is Keyboard Safe
The operator surface SHALL present clear-pending confirmation through the shared modal interaction contract while preserving the named module, pending count, authoritative revision, busy state, and command failure recovery.

#### Scenario: Keyboard user opens clear confirmation
- **WHEN** a keyboard user activates Clear pending for a module
- **THEN** focus moves into the modal with Cancel initially focused
- **AND** Tab and Shift+Tab remain within the modal
- **AND** Escape or Cancel dismisses without issuing a clear command
- **AND** focus returns to the invoking control when it remains available

#### Scenario: Clear trigger is no longer available
- **WHEN** refresh removes or disables the invoking Clear pending control before the modal closes
- **THEN** dismissal restores focus to a stable heading for the relevant module
- **AND** focus does not fall back to the document body

#### Scenario: Clear pending is confirmed
- **WHEN** an operator confirms clearing a module queue
- **THEN** exactly one clear command uses that module's current count and revision
- **AND** stale or rejected commands show an actionable error without clearing another module or current playback

### Requirement: Current Playback Is Prioritized In Operator Layout
The operator surface SHALL place current module playback after connection, error, stale, and global safety controls and before per-module queue controls, while preserving module-qualified actions and queue order.

#### Scenario: Healthy populated phone layout is opened
- **WHEN** a healthy operator snapshot with current and pending items is rendered at 390 by 844 CSS pixels
- **THEN** the Now playing heading and first actionable Skip are visible without page scrolling
- **AND** current items remain clearly identified by module

#### Scenario: Multiple modules are playing
- **WHEN** two modules have simultaneous current occurrences
- **THEN** both current cards are visible without horizontal overflow at 1440 by 1000 CSS pixels
- **AND** each Skip command continues to target only its own occurrence and module

#### Scenario: Notices consume available space
- **WHEN** connection, stale, or actionable failure notices are present
- **THEN** those notices remain above current playback
- **AND** the healthy-fixture geometry requirement does not suppress or truncate them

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

