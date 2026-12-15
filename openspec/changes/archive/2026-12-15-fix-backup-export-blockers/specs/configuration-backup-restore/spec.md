## ADDED Requirements

### Requirement: Every Supported Configuration State Can Be Exported

The system SHALL export and restore every configuration state that management accepts. Backup validation SHALL allow one active event source per provider kind and one active provider for every other capability. Export SHALL create the starter alert set first when no alert set exists.

#### Scenario: Two event-source kinds are active

- **WHEN** Twitch and Streamer.bot are both active and a management user exports configuration
- **THEN** the export succeeds and contains both active registrations

#### Scenario: Two registrations of one event-source kind are active in an archive

- **WHEN** restore preflight receives an archive with two active registrations of the same event-source kind
- **THEN** restore remains disabled and the blocker names that kind

#### Scenario: Backup is restored onto a new install

- **WHEN** no alert set exists yet and a management user restores a valid archive
- **THEN** the safety backup contains the starter alert set and the restore completes

#### Scenario: Canvas image cannot be exported

- **WHEN** a Data Overlays canvas image refers to an asset that is missing or is not a still image
- **THEN** the blocker names the canvas and the asset
