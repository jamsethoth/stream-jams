# asset-library-management Specification

## Purpose
Define global media discovery, metadata, usage-aware mutation, and asset selection within authoring workflows.
## Requirements
### Requirement: Assets Are Searchable Reviewable Global Resources
The system SHALL provide a global asset library with preview, metadata, file health, usage links, search, and filters for type, usage, status, module/set/event linkage, and tags. Search and Type SHALL remain visible on every supported viewport. Usage, Health, Module, Set, Event, and tags SHALL appear in an initially collapsed More filters disclosure that retains values when closed, reports each active non-default field and selected tag in its active count, and exposes the existing clear-filter behavior.

#### Scenario: User filters assets by tags and usage
- **WHEN** a user selects multiple tags and the unused filter
- **THEN** the system returns unused assets containing every selected tag
- **AND** tag matching is case-insensitive, trimmed, and de-duplicated
- **AND** the More filters count includes Usage once and each selected tag once
- **AND** closing and reopening the disclosure preserves the selected values and results

#### Scenario: Secondary filters are collapsed
- **WHEN** the asset library first renders on desktop or mobile
- **THEN** Search and Type remain visible
- **AND** Usage, Health, Module, Set, Event, and tags are hidden behind the collapsed More filters control
- **AND** hidden controls are not keyboard reachable

#### Scenario: Hidden secondary filters are active
- **WHEN** one or more secondary filters have non-default values while the disclosure is closed
- **THEN** the More filters control reports the active secondary-filter count
- **AND** each non-default Usage, Health, Module, Set, or Event field counts once
- **AND** each selected tag counts once
- **AND** Search and Type do not contribute to the count

#### Scenario: Secondary filters are cleared
- **WHEN** the user activates Clear filters
- **THEN** existing reset semantics restore secondary fields and tags to defaults
- **AND** the results and active secondary-filter count update accordingly

#### Scenario: Usage link opens owning alert context
- **WHEN** a user activates an asset usage link
- **THEN** the system opens the alert editor with set, event, alert, and target-profile context selected

### Requirement: Alert Editing Can Select Or Register Assets In Context

The system SHALL provide an alert-editor asset picker that can search and select compatible existing assets or validate and register a new global asset without leaving the editor flow.

#### Scenario: Compatible existing asset is selected

- **WHEN** a user opens a picker for an image layer
- **THEN** the picker offers compatible visual assets with previews, tags, and usage counts
- **AND** selection stores the global asset ID on that layer

#### Scenario: Invalid inline upload remains in context

- **WHEN** an inline upload has an unsupported type or exceeds the allowed size
- **THEN** registration does not complete
- **AND** the picker shows allowed types, size limits, and a corrective next step

### Requirement: Global Asset Changes Report Usage Impact

The system SHALL keep asset references by stable asset ID and SHALL show affected usages before replacing or deleting an in-use asset. Newly admitted playback and newly acquired previews SHALL resolve replacements, while existing owners SHALL retain their pinned media and duration version until release. Retired storage SHALL be reclaimed only after its final owner and active reader release it.

#### Scenario: In-use asset is replaced
- **WHEN** a user confirms replacement after reviewing affected usages
- **THEN** the system keeps the asset ID, updates derived metadata and preview, and reports compatibility warnings
- **AND** every compatible future reference resolves to the replacement file
- **AND** already admitted playback retains its original version and duration

#### Scenario: In-use asset deletion is guarded
- **WHEN** a user requests deletion of an asset with active references
- **THEN** the system blocks deletion or requires explicit reassignment through the approved destructive-confirmation pattern

#### Scenario: Unused asset is not automatically deleted
- **WHEN** an asset has no current usages
- **THEN** the system retains it until a user confirms deletion

### Requirement: Asset Event Labels Are Readable
The asset library SHALL display readable event labels while retaining original event values for filtering and API requests.

#### Scenario: Event label contains delimiters
- **WHEN** an asset event value is `channel_point_redemption` or another delimited value
- **THEN** the UI shows a sentence-cased readable label and submits the original value unchanged

### Requirement: Persist Timed-Media Duration
The system SHALL extract and persist nullable duration metadata for accepted audio and video assets without parsing media during a live trigger.

#### Scenario: Import records normalized duration
- **WHEN** an accepted audio or video asset completes validation and transcoding
- **THEN** the system SHALL inspect its normalized bytes and persist a positive duration in milliseconds when available
- **AND** metadata failure SHALL preserve the accepted asset with null duration

#### Scenario: Images remain untimed
- **WHEN** an image or GIF is imported
- **THEN** the system SHALL persist null duration without invoking the timed-media probe

#### Scenario: Replacement changes automatic timing
- **WHEN** an operator replaces an in-use timed asset with the same asset ID
- **THEN** the replacement duration SHALL apply to the next admitted automatic-duration playback
- **AND** an occurrence already in progress SHALL keep its original duration snapshot

#### Scenario: Legacy metadata is repaired through management
- **WHEN** an operator requests details for a selected timed asset whose stored duration is null
- **THEN** the management path SHALL inspect bounded asset bytes and persist the result
- **AND** live trigger handling SHALL NOT read or parse the asset file

### Requirement: Registered Media Previews Use Session-Owned Streams

Registered-asset previews across Assets, Alerts, Screen Effects, and Timers SHALL acquire read-only media URLs through the existing authenticated management client rather than fetch complete media Blobs. Grant creation/renewal/release SHALL preserve existing origin, CSRF, and session controls. Grants SHALL authorize one pinned version, expire after five minutes without renewal, and renew every minute while actively owned without changing their media URL. Teardown SHALL release grants; session invalidation and expiry SHALL revoke access. Unimported local File previews SHALL retain their local-only behavior.

#### Scenario: Large registered asset is previewed
- **WHEN** an authorized editor previews a supported registered video
- **THEN** its native element SHALL use a scoped streaming URL and preserve existing preview audio/silence behavior
- **AND** its URL SHALL contain no management bearer token or filesystem path

#### Scenario: Active preview renews access
- **WHEN** an owned preview renews its grant before expiry
- **THEN** the URL and pinned version SHALL remain stable and renewal SHALL NOT restart playback

#### Scenario: Background preview expires
- **WHEN** timer throttling or abandoned ownership allows a preview grant to expire
- **THEN** subsequent reads SHALL fail closed and an active preview can reacquire access through an authenticated request
- **AND** recovery SHALL NOT trigger live output

#### Scenario: Preview closes or session ends
- **WHEN** a preview is disposed or its issuing management session is invalidated
- **THEN** affected open reads SHALL be cancelled and later requests rejected
- **AND** logs and user-visible diagnostics SHALL not reveal grant tokens

### Requirement: Timer Assets Participate In Global Usage Management
The asset library SHALL treat a timer icon, start cue, and end cue as stable module-qualified usages. It SHALL expose each usage in filtering and impact summaries, navigate to the owning timer definition, and enforce compatible replacement and guarded deletion behavior.

#### Scenario: User inspects a timer icon usage
- **WHEN** an image or GIF asset is referenced by a timer definition
- **THEN** the asset library shows a Timers-module usage naming that definition
- **AND** activating the usage opens the owning timer editor

#### Scenario: Timer cue deletion is attempted
- **WHEN** an audio asset is used as a timer start or end cue and deletion is requested
- **THEN** deletion is blocked or requires explicit reassignment through the approved destructive-confirmation pattern
- **AND** the impact distinguishes start-cue and end-cue references

#### Scenario: Timer asset is replaced incompatibly
- **WHEN** replacement would change an icon to a non-image/GIF or a cue to non-audio media
- **THEN** the system reports the timer usage incompatibility and does not leave a dangling or invalid reference

### Requirement: Data Overlays Images Keep Compatible Media

The asset library SHALL require a still image when it replaces an asset that a Data Overlays canvas uses.

#### Scenario: Canvas image is replaced by other media

- **WHEN** a user replaces an asset used by a Data Overlays canvas with a GIF, video, audio or font file
- **THEN** the system refuses the replacement and explains that a Data Overlays canvas uses the asset
- **AND** the stored asset is unchanged

#### Scenario: Canvas starts using the image during its replacement

- **WHEN** a canvas that uses the image is saved while a replacement with other media is still being stored
- **THEN** the replacement is refused and the stored asset is unchanged

#### Scenario: Canvas image is replaced by another still image

- **WHEN** a user confirms a still-image replacement for an asset used by a Data Overlays canvas
- **THEN** the canvas shows the replacement

