# management-ui-ux Specification

## Purpose
Define the local management navigation, setup, authoring, and accessible configuration workflows.
## Requirements
### Requirement: Management Is A Configuration Surface

The system SHALL present management as an offline setup and configuration surface and SHALL keep live operator controls outside the MVP management experience.

#### Scenario: Management opens on setup Home

- **WHEN** a management user opens the application root
- **THEN** the system shows Home with setup readiness, the active alert-set summary, and actionable problems
- **AND** it does not show a live moderation queue or raw logs

#### Scenario: Operator console remains out of implementation scope

- **WHEN** the management UI refactor is complete
- **THEN** no runtime `/operator` console is required by this change
- **AND** operator-console Penpot artifacts remain design references only

### Requirement: Management Uses Stable Route-Based Navigation

The system SHALL provide route-based navigation for `Home`, `Event sources`, `TTS providers`, `Modules > Alerts`, `Modules > Screen Effects`, `Assets`, `Diagnostics`, and `Settings` using stable identifiers for nested resources. Live playback operations SHALL remain on the separate `/operator` surface.

#### Scenario: Deep link restores management context

- **WHEN** a user opens a valid deep link to a provider, alert, asset usage, diagnostic reference, or settings action
- **THEN** the system opens the owning page and restores the identified context
- **AND** editable display names are not used as route identity

#### Scenario: Obsolete top-level pages are removed

- **WHEN** replacement workflows are available
- **THEN** `Dashboard`, `Twitch`, `Overlays`, and `Playback` no longer appear as top-level management navigation items

### Requirement: Home Readiness Is Derived And Actionable

The system SHALL derive Home readiness from validated external service connections, starter alert-set review, and browser-source output state, and SHALL link each incomplete action to its correction flow. The active alert-set summary SHALL present profile usage derived from saved alerts and SHALL NOT present independently enabled set profiles.

#### Scenario: Provider readiness requires validation

- **WHEN** a provider has saved settings but has not passed validation
- **THEN** Home shows that setup item as incomplete
- **AND** its action opens the relevant provider setup or detail flow

#### Scenario: Setup action opens exact correction location

- **WHEN** a user activates a Home next action
- **THEN** the system opens the relevant wizard, selected alert set, browser-source section, or diagnostic correction target

#### Scenario: Active alert set uses saved profile configuration

- **WHEN** Home summarizes the active alert set
- **THEN** it names profiles in use based on enabled saved alerts and their enabled target profiles
- **AND** it does not expose a second set-level enabled or review state

### Requirement: Home Prioritizes Corrective Work

The system SHALL present actionable problems and incomplete setup before routine or completed setup content, while preserving access to all completed readiness data.

#### Scenario: Home has blocked or incomplete setup

- **WHEN** Home has actionable problems or incomplete setup rows
- **THEN** problems appear before setup content and incomplete rows remain in their existing order
- **AND** the first incomplete row is identified as the next action
- **AND** completed rows appear once in an initially collapsed native disclosure labelled with their count

#### Scenario: Home setup is complete

- **WHEN** every setup row is complete
- **THEN** Home shows a concise readiness summary and active alert-set information
- **AND** completed rows remain available in a keyboard-operable native disclosure
- **AND** toggling that disclosure performs no configuration write

#### Scenario: Home cannot establish readiness

- **WHEN** readiness data is empty, unavailable, or has no active alert set
- **THEN** Home retains actionable copy and the existing correction or retry path
- **AND** it does not duplicate full errors into a second summary

### Requirement: Provider Setup Separates Registration Validation And Activation

The system SHALL group providers by capability, use one wizard per setup flow, validate before registration, and allow multiple registrations. Event sources SHALL allow at most one active registration per provider kind, so different event-source kinds can be active together. Other capabilities SHALL allow at most one active provider.

#### Scenario: Invalid provider is not registered

- **WHEN** provider validation fails during setup
- **THEN** the wizard remains open and the provider is not registered
- **AND** the error includes a human-readable summary, next step, retry action, and reference ID when available

#### Scenario: Additional provider is registered inactive

- **WHEN** setup succeeds while another provider of that capability is active
- **THEN** the new provider is registered inactive
- **AND** activation remains a separate explicit action

#### Scenario: Event-source list separates usage from live health

- **WHEN** a user reviews registered event sources
- **THEN** each row shows whether the source is `In use` or `Not in use`, and more than one row can be `In use`
- **AND** each source in use shows its own transient live status as `Starting`, `Healthy`, `Reconnecting`, or `Error`
- **AND** an inactive source shows `Not running`
- **AND** saved validation details remain in the selected-provider detail instead of appearing as a redundant setup column

#### Scenario: Event-source runtime failure exposes actionable evidence

- **WHEN** an event source reports `Error` as its live status
- **THEN** selecting that source shows the current runtime cause, next step, occurrence time, and reference ID in the provider detail panel
- **AND** the detail provides an `Open diagnostics` link filtered to that reference ID
- **AND** the provider table remains compact instead of duplicating the full error message inline

#### Scenario: Event-source live status refreshes without page reload

- **WHEN** a user keeps the Event sources page open
- **THEN** the system refreshes registered-provider live status every five seconds without requiring a page reload
- **AND** the selected provider remains selected as status changes
- **AND** a refresh failure preserves the last known provider state and shows an actionable refresh error

#### Scenario: Activation reports alert impact

- **WHEN** a user requests activation of a provider whose kind is not used by all relevant active alerts
- **THEN** the system reports matched and unmatched impact before activation
- **AND** blockers prevent activation while warnings require confirmation

#### Scenario: Activation warns about overlapping Twitch sources

- **WHEN** a user activates direct Twitch while a Streamer.bot registration with Twitch forwarding is active, or the reverse
- **THEN** the confirmation explains that the same Twitch events arrive from both sources and duplicates are merged
- **AND** it links to the Streamer.bot setting that turns Twitch forwarding off

### Requirement: Management Interactions Are Explicit Accessible And Traceable

The system SHALL use explicit domain saves, dirty-state guards, consistent confirmations, keyboard-operable controls, non-color status cues, System/Dark/Light themes, reduced-motion behavior, and actionable failures.

#### Scenario: Dirty domain state blocks navigation

- **WHEN** a user navigates away from unsaved provider, alert-set, alert-editor, asset, or restore state
- **THEN** the system offers `Save and leave`, `Discard`, and `Cancel` where saving is valid
- **AND** no unsaved change is silently lost

#### Scenario: Failure provides a recovery path

- **WHEN** a user-facing operation fails
- **THEN** the system shows a human-readable summary, known cause, next step, severity, useful timestamp, and reference ID when available
- **AND** it provides a correction deep link when the owning surface is known

#### Scenario: Expired management session is renewed

- **WHEN** an authenticated management request is rejected because its local session expired or no longer exists
- **THEN** the management client creates a replacement session and retries the request once
- **AND** the user does not need to reload the page to restore management polling or actions

#### Scenario: Canvas is unavailable on narrow mobile

- **WHEN** a user opens the focused alert editor below the supported canvas width
- **THEN** the system shows a clear larger-screen requirement
- **AND** management status and simple non-canvas edits remain readable on mobile

### Requirement: Advanced Settings Use Progressive Disclosure
The management UI SHALL keep common appearance and desktop behavior accessible while grouping advanced server, storage, audio-output, and overlay-surface workflows in keyboard-operable native disclosures with meaningful visible summaries.

#### Scenario: Settings opens
- **WHEN** the user opens Settings without a deep link or active error
- **THEN** advanced disclosures are initially collapsed and their controlled form state survives collapse and reopen

#### Scenario: Settings contains attention
- **WHEN** a grouped workflow has an error or required attention
- **THEN** that state remains discoverable and the affected controls can be reached without losing edits

#### Scenario: Enabled desktop output is unavailable
- **WHEN** a saved desktop surface is enabled and the desktop output capability is unavailable or failed
- **THEN** the collapsed Overlay surfaces summary reports attention and opening it reveals the actionable desktop status

#### Scenario: Unused desktop output is unavailable
- **WHEN** desktop output is unavailable but every desktop surface is disabled
- **THEN** the collapsed Overlay surfaces summary does not report a false warning

### Requirement: Home Separates Setup And Alert Configuration
Home SHALL report setup completion separately from a read-only summary of enabled alert configuration requiring attention.

#### Scenario: Setup is complete but an enabled alert needs attention
- **WHEN** all setup steps are complete and an enabled alert configuration needs review
- **THEN** Home retains the setup-complete result and shows a separate Alert configuration section with the alert name and editor link

#### Scenario: Configuration cannot be established
- **WHEN** there is no active set, no enabled alert, a saved document is unavailable, or readiness is ambiguous
- **THEN** Home describes the exact empty, unavailable, or review-needed state without claiming playback or delivery readiness

### Requirement: Mobile Management Navigation Uses A Compact Disclosure
At the existing compact-navigation breakpoint, management SHALL show a short product/current-section header and an initially collapsed Navigation button that reveals all existing destinations in one readable column while desktop navigation remains unchanged.

#### Scenario: Mobile route opens directly
- **WHEN** a management child route opens at the compact breakpoint
- **THEN** the collapsed header identifies Stream Jams and the current section within approximately 120 CSS pixels of height
- **AND** hidden navigation links are not keyboard reachable
- **AND** the page has no horizontal overflow at 390 CSS pixels wide

#### Scenario: Navigation disclosure is operated by keyboard
- **WHEN** a keyboard user activates the Navigation button
- **THEN** the button exposes `aria-expanded` and `aria-controls`
- **AND** existing destinations appear in a single column with Modules and its children visibly grouped
- **AND** Escape closes the disclosure and restores focus to the button without trapping focus

#### Scenario: Mobile navigation succeeds
- **WHEN** a user follows a destination and the guarded route transition succeeds
- **THEN** the active route and `aria-current` update through the existing route boundary
- **AND** the disclosure closes

#### Scenario: Dirty navigation is canceled
- **WHEN** an unsaved-change confirmation cancels a requested mobile route transition
- **THEN** the active route does not change
- **AND** the navigation disclosure and current route context remain available

#### Scenario: Desktop navigation is rendered
- **WHEN** management is wider than the compact breakpoint
- **THEN** the existing sidebar hierarchy and every current destination remain visible without disclosure interaction

### Requirement: Event Source Warnings Are Separate From Live Status
The Event sources page SHALL show problems that do not stop an event source's connection, namely rejected events and events the provider does not offer, as warnings beside its live status, never as `Error`.

#### Scenario: Rejected events show as a warning
- **WHEN** an event source in use has rejected events since Stream Jams last connected it
- **THEN** its row shows a warning marker beside its live status, which stays `Healthy` while the connection is healthy
- **AND** selecting the source shows a warning notice with the number of rejected events, the time of the last one and an `Open diagnostics` link filtered to its reference ID

#### Scenario: The rejected-event count resets when Stream Jams connects the source
- **WHEN** the user reconnects or deactivates the source, or Stream Jams restarts
- **THEN** the count starts again from zero and the warning disappears until the next rejected event
- **AND** an automatic socket reconnect does not reset the count

#### Scenario: Missing provider events show as a warning
- **WHEN** a connected event source does not offer one or more events that Stream Jams subscribes to
- **THEN** its row shows a warning marker beside its live status
- **AND** selecting the source shows a warning notice naming the missing events

#### Scenario: Home does not show event-source warnings
- **WHEN** an event source has only warnings and a healthy connection
- **THEN** Home does not report a problem for that source

