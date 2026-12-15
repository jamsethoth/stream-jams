# timer-overlay-module Specification

## Purpose

Define the implemented timer-overlay-module capability.

## Requirements

### Requirement: Reusable Timer Definitions Are Persisted And Validated
The system SHALL let authorized management users create, inspect, edit, and delete reusable timer definitions with a stable opaque ID, non-empty display label, positive duration, optional compatible image/GIF icon asset, optional compatible start and end audio assets, and explicit audio output selection. The system SHALL persist definitions in SQLite and validate asset and route references atomically.

#### Scenario: Management creates a reusable timer
- **WHEN** an authorized user saves a valid `Cat Paws` definition with a five-minute duration, icon, cues, and outputs
- **THEN** the system persists it under a stable ID and returns it in the Timers module inventory
- **AND** editing its label later does not change that ID

#### Scenario: Definition references an incompatible asset
- **WHEN** a save uses an audio asset as the icon or a non-audio asset as a cue
- **THEN** the save is rejected without changing the prior definition

#### Scenario: Active definition deletion is attempted
- **WHEN** a timer definition is running, paused, or holding its completed state
- **THEN** deletion is rejected with an actionable instruction to stop the timer first

### Requirement: Each Definition Owns At Most One Active Run
The system SHALL allow different timer definitions to run concurrently while allowing at most one active run for each definition. The coordinator SHALL own runtime state and generation identity. Local recovery SHALL retain positive active remainders and restore them paused without subtracting offline time or replaying cues, as specified by the persistent-event-timers capability. Stopped and completed runs SHALL remain absent on restart.

#### Scenario: Two definitions start
- **WHEN** the user starts `Cat Paws` and `Hydration`
- **THEN** both definitions have independent active runs
- **AND** neither run delays or replaces the other

#### Scenario: Application restarts with timers active
- **WHEN** Stream Jams restarts after one or more timers were running or paused
- **THEN** every saved definition remains available
- **AND** positive retained remainders restore paused without subtracting downtime or replaying cues; stopped and completed runs remain idle

### Requirement: Timer Commands Have Deterministic Retry-Safe Semantics
The system SHALL implement start, pause, resume, stop, and restart against a server-authoritative timer generation. Start, pause, resume, and stop SHALL be idempotent for already-satisfied states, while restart SHALL deliberately create a new full-duration generation.

#### Scenario: Start is retried while running
- **WHEN** Start is received more than once for an already running definition
- **THEN** the original generation and deadline remain unchanged
- **AND** the start cue is not replayed

#### Scenario: Running timer is paused and resumed
- **WHEN** Pause freezes a running timer and Resume is later invoked
- **THEN** the frozen positive remainder is preserved while paused
- **AND** Resume creates a new end epoch from that remainder without playing the start cue

#### Scenario: Timer is stopped
- **WHEN** Stop targets a running, paused, or completed-hold timer
- **THEN** its scheduled work and owned cue playback are cancelled and it returns immediately to idle
- **AND** no end cue is emitted

#### Scenario: Timer is restarted
- **WHEN** Restart targets a timer in any state
- **THEN** any prior generation is invalidated and a new full-duration run begins
- **AND** the start cue is emitted once for the new generation

### Requirement: Natural Completion Is Server Authoritative
The server SHALL determine natural completion from the active generation's deadline, emit the end cue once, expose a completed `00:00` state for three seconds, and then return the definition to idle. Stale callbacks and acknowledgements SHALL NOT complete or mutate a replacement generation.

#### Scenario: Running timer reaches zero
- **WHEN** the authoritative deadline for the current generation is reached
- **THEN** the server emits one completed state and one end-cue occurrence
- **AND** the card remains at `00:00` for three seconds before becoming idle

#### Scenario: Old completion fires after restart command
- **WHEN** a scheduler callback belongs to a generation replaced by Restart
- **THEN** it cannot emit an end cue, hide, or otherwise mutate the replacement generation

### Requirement: Overlay Clients Derive Time From Authoritative Snapshots
Running snapshots SHALL include absolute timing and generation identity, paused snapshots SHALL include a frozen remainder, and clients SHALL derive display time without owning the lifecycle. Reconnecting and late clients SHALL receive the current snapshot and join at the correct remainder.

#### Scenario: Browser source reconnects during a run
- **WHEN** a browser source reconnects after a timer has been running for part of its duration
- **THEN** it renders the remainder derived from the current deadline rather than restarting from the saved duration

#### Scenario: Every overlay disconnects
- **WHEN** no browser or desktop visual recipient remains connected
- **THEN** the server continues the timer and completes it at the same authoritative deadline

#### Scenario: Long timer exceeds one platform timeout interval
- **WHEN** a valid duration cannot be represented by one native scheduler delay
- **THEN** the coordinator reschedules bounded waits against the same deadline
- **AND** it does not truncate or extend the timer

### Requirement: Timers Render Through Registered Shared Outputs
The Timers module SHALL produce normalized visual snapshots for landscape and vertical ordinary module browser outputs and the opt-in desktop overlay. Module enablement and per-surface visibility SHALL suppress visual contribution without stopping timer state or independently selected cue audio.

#### Scenario: One timer appears on browser and desktop
- **WHEN** an active timer is enabled and visible on a connected browser surface and configured desktop surface
- **THEN** both render the same definition snapshot, state, and remaining time with independent browser-local and desktop-scene placement

#### Scenario: Timer layer is hidden on one surface
- **WHEN** the Timers layer is hidden on one shared surface
- **THEN** that surface renders no timer cards
- **AND** active timers, other surfaces, and selected cue outputs remain unchanged

#### Scenario: Management disables the Timers module
- **WHEN** an authorized user confirms Disable Timers module from the Timers inventory header
- **THEN** management shows the module as disabled and offers Enable Timers module
- **AND** timer definitions, active runs, cue routing, and unsaved overlay-layout edits remain unchanged

#### Scenario: Scene placement is changed
- **WHEN** a Timer desktop region is moved or scaled
- **THEN** only desktop geometry changes and browser card geometry/canvas dimensions remain fixed

### Requirement: Timer Stack Presentation Is Configurable And Deterministic

Each landscape/vertical target profile SHALL store independent bounded card geometry, appearance, vertical/horizontal orientation and a visible maximum from 1 through 12. Desktop placement/scale SHALL be separate from content geometry. Browser slots SHALL have fixed configured dimensions independent of active count and reserve the overflow badge outside the visible slot count. Default/migrated appearance SHALL match existing bounded size-derived typography/spacing; explicit visual edits SHALL use the per-profile saved appearance. Labels SHALL remain single-line dynamically ellipsized, countdowns right-aligned and contents vertically centered. A default clock icon SHALL appear when no user icon is configured. The badge SHALL appear after the last visible card: below top-to-bottom stacks and to the right of left-to-right stacks, and at the opposite end when the stack direction is reversed, with fixed space and bounded text for large counts. Desktop continues to use landscape appearance; profile editing does not alter timer runtime state.

#### Scenario: Running and paused timers share a region
- **WHEN** several timers are active
- **THEN** completed-hold timers appear first at zero, running timers follow by earliest projected finish, and paused timers follow by least frozen remaining time
- **AND** equal values use stable definition identity as a deterministic tie-break

#### Scenario: Horizontal capacity is configured
- **WHEN** a horizontal region has a visible maximum of four and at least four timers are active
- **THEN** up to four actual timer boxes divide the region into consistent equal slots
- **AND** a long label truncates without changing its box dimensions

#### Scenario: Active count exceeds the visible maximum
- **WHEN** six timers are active in a region configured to show four
- **THEN** the four highest-priority timers remain visible
- **AND** a small `+2 more` badge appears without consuming one of the four timer slots

#### Scenario: Management previews saved and example timers
- **WHEN** the management preview has fewer saved definitions than its configured visible maximum
- **THEN** saved definitions appear before synthetic examples with their saved labels and configured icons
- **AND** synthetic examples use the default clock icon, include numbered timer names and one visible deliberately long name, and include two additional items represented by the overflow badge

#### Scenario: Profile appearance is saved independently
- **WHEN** vertical typography, color, card size or spacing is saved
- **THEN** landscape appearance is unchanged and both survive reload/restore
- **AND** existing runs, stable sort order, deadlines, cue routing and generation guards are unchanged

#### Scenario: Legacy edge fitting is preserved
- **WHEN** an older region at a scene edge is upgraded
- **THEN** its fractional slots and native style defaults are retained and its previous effective edge scale becomes desktop-only scale
- **AND** browser content is laid out locally without inheriting that desktop scale

### Requirement: Timer Cues Follow Explicit Audio Outputs
Each timer definition SHALL apply one Browser Source flag and zero or more named local-device routes to both its start and end cues. Cue admission SHALL occur once per applicable run transition before visual profile expansion, and cue failure SHALL NOT block, cancel, or extend timer state.

#### Scenario: Start cue uses browser and device outputs
- **WHEN** a timer starts with Browser Source and two available named routes selected
- **THEN** each selected browser recipient receives its normalized cue and each distinct selected physical device receives one cue
- **AND** visual delivery to multiple profiles does not duplicate physical-device playback

#### Scenario: End cue asset is unavailable
- **WHEN** a timer naturally completes but its end cue cannot be prepared
- **THEN** the timer still enters the three-second completed state and then becomes idle
- **AND** management or Operator receives an actionable cue diagnostic

### Requirement: Management And Operator Expose Appropriate Timer Controls
The Timers management page SHALL author every definition, preview profile presentation, manage automation setup, and expose full state-aware controls. Operator SHALL show only running, paused, or completed-hold timers with compact pause/resume, stop, and restart controls in authoritative display order.

#### Scenario: Idle timer is visible in management
- **WHEN** a saved definition is idle
- **THEN** the Timers page shows Start and Edit for that definition
- **AND** Operator does not show it

#### Scenario: Paused timer is controlled from Operator
- **WHEN** a keyboard user resumes a paused timer from Operator
- **THEN** focus remains predictable and the resulting state is announced semantically
- **AND** the same resumed state appears in management and overlay snapshots

#### Scenario: Active definition is edited
- **WHEN** management saves changes to a definition with an active run
- **THEN** the current run retains its admitted label, duration, assets, and outputs
- **AND** the next run uses the saved changes

### Requirement: Timer Failures Are Bounded And Fail Closed
Invalid timer presentation, missing assets, disconnected outputs, and cue failures SHALL be isolated to the affected element or recipient. Production overlays SHALL remain transparent without debug text, while management, Operator, and logs SHALL expose redacted actionable diagnostics.

#### Scenario: Icon asset is missing
- **WHEN** an active timer's saved icon cannot be resolved
- **THEN** its label and countdown remain visible without an icon
- **AND** a management diagnostic identifies the affected timer without exposing a filesystem path

#### Scenario: Region configuration is invalid
- **WHEN** management submits out-of-bounds geometry, orientation, or visible capacity
- **THEN** the save is rejected atomically and the prior configuration remains authoritative

### Requirement: Timer Stack Direction Is Configurable
Each Timer profile appearance SHALL offer four stack directions: top to bottom, bottom to top, left to right and right to left.

A reversed direction SHALL place the first card in visible order at the bottom (vertical) or right (horizontal) end of the reserved footprint, with later cards stepping toward the start. In a reversed stack the overflow badge SHALL sit at the top (vertical) or left (horizontal) end, beyond the last visible card. Direction SHALL NOT change the sort order, the browser content canvas size, the reserved footprint or the saved desktop placement.

Desktop placement MAY override the reverse flag for the desktop overlay only. When it has no override, the desktop overlay SHALL follow the profile appearance. Configurations saved without a direction SHALL keep the original top-to-bottom or left-to-right behaviour.

#### Scenario: Bottom-anchored stack lists soonest timer at the bottom
- **WHEN** the operator saves Bottom to top and six timers are active with four visible
- **THEN** the browser source shows the timer with the least time remaining in the bottom slot and the next three above it
- **AND** the "+2 more" badge sits above the topmost card, without changing the browser canvas size

#### Scenario: Desktop keeps its own direction
- **WHEN** the browser source direction is Bottom to top and the desktop direction is set to Top to bottom
- **THEN** the desktop overlay lists the soonest timer at the top with the badge below the cards, and the browser source stays reversed

#### Scenario: Older configuration keeps its direction
- **WHEN** a saved Timer configuration has no direction
- **THEN** it validates unchanged and renders top to bottom or left to right as before

### Requirement: Timer Card Shadow Is Configurable
Each Timer profile appearance SHALL offer a card shadow with X and Y offset, blur, spread and an RGBA color, using the same shadow fields as the Music widget. A fully transparent color SHALL mean no shadow.

The browser content canvas SHALL reserve a transparent margin on each side sized from the shadow, and no margin when the shadow is off. Configurations saved without a shadow SHALL keep the original card shadow and the original 48/40/48/56px margin.

#### Scenario: Shadow off starts the stack at the source corner
- **WHEN** the operator turns the Timer shadow off and saves
- **THEN** the browser source content canvas shrinks to the stack's footprint with no margin, so the first card of a top-to-bottom or left-to-right stack sits at its top-left corner

#### Scenario: Older configuration keeps its shadow
- **WHEN** a saved Timer configuration has no shadow
- **THEN** cards render with the original shadow and the browser content canvas keeps its original size
