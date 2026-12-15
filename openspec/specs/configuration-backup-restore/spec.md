# configuration-backup-restore

## Purpose

Define lossless portable configuration backup and restore, explicit archive compatibility, and safe handling of credential-linked runtime state.
## Requirements
### Requirement: Configuration Round Trips Preserve Ordered Alert State

The system SHALL export and restore every portable alert-variant field, including `variant_order`, without changing variant order or default-variant semantics.

#### Scenario: Variant IDs do not match saved order

- **WHEN** a version-2 backup contains variants whose lexical ID order differs from their saved `variant_order`
- **THEN** restore recreates the same ordered variants
- **AND** the same variant remains the default alert variant after restore

#### Scenario: Portable snapshot schema drifts

- **WHEN** a migration adds a table, or adds a column to a portable table, that is absent from the owned backup mapping and is not explicitly allowlisted as local-only or regenerated
- **THEN** the backup schema-drift check fails before release

### Requirement: Lossy Legacy Archives Are Rejected Explicitly

The system SHALL identify archive-version-1 backups affected by the missing variant-order field and SHALL NOT silently reconstruct their order from IDs or priority.

#### Scenario: Affected version-1 archive is validated

- **WHEN** restore preflight receives an archive-version-1 backup from the schema that introduced ordered variants
- **THEN** preflight returns a blocker explaining that the archive did not capture variant order
- **AND** the original archive remains unchanged

#### Scenario: New backup is exported

- **WHEN** a management user exports configuration after this change
- **THEN** the archive manifest declares archive version 2
- **AND** its configuration checksum covers the serialized `variant_order` values

### Requirement: Credential-Linked Runtime State Is Not Portable

The system SHALL exclude Twitch account and token state from portable configuration and SHALL require reconnect after a successful restore.

#### Scenario: Restore replaces a connected destination profile

- **WHEN** a valid configuration archive is restored over a destination with a connected Twitch account
- **THEN** the restored database has no connected Twitch account row
- **AND** prior token references are removed after database replacement
- **AND** management status requires Twitch reconnect

#### Scenario: Restore fails after capturing destination state

- **WHEN** configuration replacement fails before restore completion
- **THEN** the operational restore point restores the prior Twitch account row with the other database state
- **AND** prior token references remain available

#### Scenario: Old token cleanup fails after replacement

- **WHEN** database restore succeeds but removal of an old token reference fails
- **THEN** the database remains disconnected
- **AND** diagnostics report an actionable orphan-secret warning without exposing token material

### Requirement: Configuration Export Is Complete Versioned And Secret-Free

The system SHALL export a `.streamjams-backup` archive containing a versioned manifest, user configuration, assets, checksums, app/schema versions, and non-secret provider metadata without credentials, tokens, route keys, or other secrets.

#### Scenario: Full backup is exported

- **WHEN** a management user exports configuration
- **THEN** the archive contains the manifest, configuration records, referenced and unreferenced user assets, checksums, and compatibility versions
- **AND** it excludes provider credentials, authorization tokens, overlay route keys, and local secret-store values

### Requirement: Restore Is Validated Before Mutation

The system SHALL inspect archive structure, versions, checksums, schemas, assets, and required capacity before enabling restore. It SHALL apply the current database schema's own rules and the owning modules' own validation to portable records, without reading or changing installed configuration.

#### Scenario: Invalid archive cannot be restored

- **WHEN** validation finds a malformed manifest, unsupported schema, checksum mismatch, invalid record, or missing required asset
- **THEN** restore remains disabled
- **AND** the system reports each blocker with its cause and corrective next step

#### Scenario: One record has several faults

- **WHEN** one record breaks several value, uniqueness, or reference rules
- **THEN** the system reports every one of them, including when another value of that record is empty or unreadable

#### Scenario: Screen Effect set names differ only by an accented letter's case

- **WHEN** the app has saved Screen Effect sets named "ÉTÉ" and "été"
- **THEN** the configuration can be exported and restored

#### Scenario: Unreadable value may be private

- **WHEN** a record holds unreadable JSON or a provider setting that is not allowed in a backup
- **THEN** the blocker names the record and does not repeat the value

#### Scenario: Valid archive shows impact summary

- **WHEN** archive validation succeeds
- **THEN** the system shows what configuration, providers, alert sets, assets, and preferences will be added or replaced before confirmation

### Requirement: Restore Protects Current Data And Runtime

The system SHALL block restore during live intake or playback, create a safety backup before replacement, apply data transactionally, and regenerate overlay route keys by default.

#### Scenario: Live activity blocks restore

- **WHEN** event intake or alert playback is active
- **THEN** restore cannot start
- **AND** the system explains how to stop the active runtime safely

#### Scenario: Safety backup fails

- **WHEN** the pre-restore safety backup cannot be completed
- **THEN** restore stops without replacing current data
- **AND** the failure includes a next step and reference ID when available

#### Scenario: Restore succeeds with regenerated route keys

- **WHEN** a validated restore completes with the default security option
- **THEN** configuration and assets are replaced atomically, new overlay route keys are generated, and the user is told to update browser-source URLs and reconnect providers whose secrets were excluded

### Requirement: Desktop Close Preference Round Trips
Portable configuration SHALL include the non-secret desktop close-to-tray preference, default an omitted preference to true, and preserve the destination's original value during failed-restore rollback. Restoring the preference SHALL NOT itself close a window or terminate a service.

#### Scenario: Older configuration omits desktop preferences
- **WHEN** otherwise compatible configuration without a desktop section is parsed
- **THEN** close-to-tray defaults to true without invalidating other configuration

#### Scenario: Desktop preference is restored
- **WHEN** a compatible backup with close-to-tray disabled is restored successfully
- **THEN** the persisted preference is disabled and the running desktop host adopts it for the next window-close decision

#### Scenario: Restore fails after preference replacement
- **WHEN** configuration replacement fails after changing desktop preferences
- **THEN** rollback restores the original preference and the running host receives the restored value

### Requirement: Audio Route Definitions Are Portable But Device Bindings Are Local
Portable backups SHALL include stable audio-route IDs, names and alert assignments while explicitly excluding device IDs, device-label bindings and automatic-follow consent as local-only data. Restore SHALL require rebinding and validate every saved route reference. Operational rollback SHALL preserve the exact prior bindings and consent.

#### Scenario: Routed alerts are exported
- **WHEN** a configuration backup is exported
- **THEN** it contains route IDs/names and alert output assignments with local device ID and label fields cleared and automatic-follow consent disabled
- **AND** schema-drift checks explicitly account for the local-only fields

#### Scenario: Valid routed configuration is restored
- **WHEN** a compatible backup is restored
- **THEN** route identities and assignments survive unchanged, device bindings are cleared, automatic following is disabled, and management names the routes requiring setup
- **AND** no route falls back to or follows a device until the operator explicitly binds and opts in

#### Scenario: Archive retains local audio consent
- **WHEN** preflight finds an audio device ID, device label or enabled automatic-follow flag in a portable archive
- **THEN** restore is blocked before mutation with an actionable validation error

#### Scenario: Archive contains an orphaned route reference
- **WHEN** preflight finds an alert assignment whose route is absent
- **THEN** restore is blocked before mutation with a correction message

#### Scenario: Restore fails after route replacement
- **WHEN** replacement fails after capturing the destination state
- **THEN** rollback restores prior route definitions, device bindings, consent and alert assignments together

#### Scenario: Local device audio is active during restore
- **WHEN** a restore is requested while device playback is active even without browser clients
- **THEN** the existing live-runtime restore blocker prevents replacement

#### Scenario: Older archive schema is unsupported
- **WHEN** an archive uses a schema version not supported by the current restore implementation
- **THEN** existing compatibility preflight rejects it explicitly rather than silently inventing route data or loosening validation

### Requirement: Restore Disclosure Preserves Preflight Safety
The management UI SHALL expose backup selection and preflight clearly while rendering restore confirmation and regeneration controls only after a valid preflight.

#### Scenario: Backup preflight has not succeeded
- **WHEN** no backup has passed preflight or preflight reports a blocker
- **THEN** restore confirmation and regeneration controls are absent and the selection path or blocker remains visible

#### Scenario: Restore deep link opens
- **WHEN** Settings loads with the `#backup-restore` fragment
- **THEN** the native disclosure containing backup and restore is open and keyboard reachable

### Requirement: Obsolete Alert-Set Profile Metadata Is Not Portable State

Portable configuration SHALL preserve per-alert target-profile enablement and review state in alert documents while omitting obsolete alert-set-level profile fields from newly exported set metadata. Compatible legacy rows containing those redundant fields SHALL NOT overwrite alert documents during restore.

#### Scenario: Current backup is exported

- **WHEN** a management user exports configuration after the set-profile migration
- **THEN** alert-set metadata contains only set identity and starter review fields
- **AND** each alert document retains its Landscape and Vertical enablement, review, and layout values

#### Scenario: Compatible legacy configuration is restored

- **WHEN** restore receives otherwise compatible alert-set metadata containing legacy Landscape and Vertical enabled and review fields together with saved alert documents
- **THEN** restore ignores the obsolete set fields
- **AND** it restores each alert document's target-profile state unchanged

### Requirement: Portable Desktop Bindings Are Inert
Portable backups SHALL preserve desktop surface layer order and opacity while clearing the machine-local display ID, display label and automatic-follow consent and disabling desktop output. Restore SHALL NOT reactivate automatic display matching on another machine.

#### Scenario: Desktop surface is exported
- **WHEN** a bound opted-in desktop surface is exported
- **THEN** the portable surface is disabled with display ID and label cleared and automatic-follow consent false
- **AND** its layer order and opacity are retained

#### Scenario: Archive retains local desktop consent
- **WHEN** preflight finds a display ID, display label or enabled automatic-follow flag in portable desktop configuration
- **THEN** restore is blocked before mutation with an actionable validation error

#### Scenario: Legacy desktop configuration is restored
- **WHEN** a compatible legacy archive omits display label and automatic-follow fields
- **THEN** they default to null and false while the portable desktop surface remains disabled and unbound

### Requirement: Timer Configuration Is Portable But Live And Secret State Is Not
Portable configuration SHALL include saved timer definitions, stable timer IDs, compatible asset references, non-secret audio selections, and independent per-profile visual configuration and desktop-only placement/scale. It SHALL exclude active timer runs and raw or verified automation credential material. A restored profile SHALL require explicit generation of a new timer automation credential.

#### Scenario: Timer configuration is exported
- **WHEN** a management user exports a configuration containing saved timers
- **THEN** the archive includes definitions, presentation settings, route IDs, and required icon/cue assets
- **AND** it contains no running/paused/completed state, automation bearer, or bearer verifier

#### Scenario: Timer configuration is restored
- **WHEN** a compatible archive with valid timer definitions and referenced assets/routes is restored
- **THEN** the definitions and presentation settings retain their stable identities and every timer starts idle
- **AND** timer automation remains disabled until management generates a new credential

#### Scenario: Timer archive has an invalid reference
- **WHEN** preflight finds a missing timer asset, incompatible media type, or nonexistent named audio route
- **THEN** restore is blocked before mutation with an actionable correction

#### Scenario: Restore fails after capturing destination state
- **WHEN** configuration replacement fails before completion
- **THEN** operational rollback restores the prior timer definitions, presentation, and destination automation credential state
- **AND** no timer run starts or cue plays during rollback

### Requirement: Data overlay backup
Versioned backups SHALL include values with their current content and reset defaults, goals with baselines, reset groups, Operator pins, canvases and asset references. Backups SHALL exclude runtime IDs and connection status.

#### Scenario: Round trip
- **WHEN** a profile with a goal shown on two canvases is exported and restored
- **THEN** the goal, its baseline, its value's content and both canvases' references are preserved

### Requirement: Data overlay restore safety
Restore SHALL validate every data overlay reference before mutation and apply all data overlay sections in one transaction under the existing maintenance guard. Restored canvases SHALL start disabled until reviewed. A failed restore SHALL leave the existing profile unchanged.

#### Scenario: Invalid reference
- **WHEN** a backup contains a canvas element bound to a missing value
- **THEN** restore fails and the existing profile is unchanged

#### Scenario: Canvases start disabled
- **WHEN** a valid backup with an enabled canvas is restored
- **THEN** the canvas is present but disabled until the user enables it

### Requirement: Template backup
Versioned backups SHALL include saved user templates with their slots and asset references. Bundled starters SHALL NOT be exported.

#### Scenario: Templates round trip
- **WHEN** a profile with two saved templates is exported and restored
- **THEN** both templates are available with their slots

### Requirement: Legacy output configuration is normalized before restore
Supported legacy backup preflight SHALL apply the same pure Timer/Video layout upgrader as in-place migration and remove retired test/unified output metadata and unified-browser surface rows before domain validation or route-key regeneration. It SHALL disclose retired outputs, retain valid ordinary module/profile identities, and block invalid upgraded candidates before mutation. New exports SHALL omit retired outputs/surfaces. Portable restore SHALL regenerate fresh ordinary keys under the existing secret-exclusion policy; in-place database upgrade SHALL preserve existing ordinary keys. Private desktop composition eligibility SHALL not depend on retired output metadata.

#### Scenario: Old archive contains test and unified sources
- **WHEN** a supported pre-change archive is preflighted and restored
- **THEN** only remaining ordinary output metadata produces fresh route keys and no test/unified key or surface is recreated
- **AND** migrated geometry preserves desktop appearance, while portable monitor ID/label/follow consent stay cleared and desktop stays disabled/unbound

#### Scenario: Restart after repeated restore
- **WHEN** a migrated installation restarts or restores the same supported archive again
- **THEN** defaults and registry reconciliation do not recreate retired outputs and layout migration does not apply scaling twice

#### Scenario: Preflight or replacement fails
- **WHEN** geometry/reference validation fails or replacement cannot complete
- **THEN** invalid preflight performs no mutation and replacement rollback restores destination config, credentials and maintenance state without starting playback or timers

### Requirement: Restorable Backup Schemas Follow The Current Schema
Restore preflight SHALL accept an archive whose schema version is an integer from 19 up to and including the app's current schema version, and SHALL reject any other schema version with the existing unsupported-schema blocker. Adding a migration SHALL NOT require editing the accepted range; per-version upgrades and typed preflight validation SHALL continue to decide whether the archive's rows restore.

#### Scenario: A migration is added
- **WHEN** the app's current schema advances by one migration
- **THEN** a backup made at the previous schema, or any schema from 19, passes the schema-version check without code changes to the accepted range

#### Scenario: Backup from a newer app
- **WHEN** an archive's schema version is above the app's current schema version
- **THEN** preflight blocks it as an unsupported schema before mutation

#### Scenario: Backup older than schema 19
- **WHEN** an archive's schema version is below 19
- **THEN** preflight blocks it as an unsupported schema before mutation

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

