# alert-configuration-management

## Purpose

Define management UI behavior for configuring alert collections, rules, variants, media, layout, and local test alerts.
## Requirements
### Requirement: Alert Rules Are Fully Managed

The system SHALL allow authorized management users to create, edit, enable, disable, and delete alert rules with event type, collection membership, conditions, cooldown, and priority.

#### Scenario: Rule with condition is saved

- **WHEN** a management user creates a cheer rule with a minimum amount condition
- **THEN** the system persists the rule and applies that condition during alert matching

#### Scenario: Minimal normalized condition fields are available

- **WHEN** a management user configures rule conditions
- **THEN** the first release exposes normalized `amount`, `tier`, and `rewardId` condition fields
- **AND** broader provider or actor fields are not required in this change

#### Scenario: Rule delete shows impact before acceptance

- **WHEN** a management user requests deletion of an alert rule
- **THEN** the system shows a confirmation with an impact summary before deletion is accepted
- **AND** the summary explains that deleting the rule also deletes its conditions and variants

### Requirement: Alert Variants Are Fully Managed

The system SHALL allow authorized management users to create, edit, enable, disable, duplicate, reset, and delete alert defaults and variations with layers, global asset references, per-profile layout, duration, conditions, weight, and priority.

#### Scenario: Alert is created from the selected set

- **WHEN** a management user chooses `Add alert` in an expanded alert set and selects a supported canonical event type
- **THEN** the system creates a disabled empty alert for that event type
- **AND** both target profiles and the alert are marked for review
- **AND** the focused editor opens for the new alert without changing which alert set is active
- **AND** creation failure remains visible with a human-readable cause, next step, and reference ID when available

#### Scenario: Variant with media assets is saved

- **WHEN** a management user selects visual and audio assets for an alert variation
- **THEN** the system persists global asset IDs and overlay playback renders them through overlay-safe asset URLs

#### Scenario: Asset pickers filter by layer role

- **WHEN** a management user chooses media for a visual or audio layer
- **THEN** the picker offers only compatible asset types
- **AND** it presents preview and imported metadata instead of requiring manual asset IDs or URLs

#### Scenario: Canvas and numeric edits share one layout

- **WHEN** a management user changes layer geometry on the canvas or in the inspector
- **THEN** both controls update the same `x`, `y`, `width`, `height`, and ordering values for the selected target profile

#### Scenario: Variation delete shows impact before acceptance

- **WHEN** a management user requests deletion of an alert variation
- **THEN** the system shows a confirmation with an impact summary before deletion is accepted
- **AND** the summary explains that only the selected variation and its profile layouts are removed

### Requirement: Empty Alert Initialization Is Explicit And Non-Destructive

The system SHALL persist new default alerts and first-run starter alerts as disabled, needs-review editor documents with zero text, shape, image, video, audio, or TTS layers and empty Landscape and Vertical layer layouts. Default reset SHALL produce the same empty document. Existing stored alerts SHALL NOT be rewritten, while variations and duplicates SHALL continue copying their source alert design.

#### Scenario: First-run starter alerts are created

- **WHEN** the system creates the first Default alert set
- **THEN** each seeded starter alert has a stored editor document with no layers
- **AND** its Landscape and Vertical layouts contain no layer geometry
- **AND** it remains disabled and needs review

#### Scenario: New default alert is created

- **WHEN** a management user creates a supported default alert
- **THEN** its stored editor document has no layers or profile geometry
- **AND** no starter theme is selected or materialized

#### Scenario: Default alert is reset

- **WHEN** a management user confirms reset of a default alert
- **THEN** its design is replaced by the empty alert document
- **AND** its variations retain their own saved designs

#### Scenario: Existing and copied designs are preserved

- **WHEN** the change is deployed or a management user creates a variation or duplicate
- **THEN** existing stored alert documents are not rewritten
- **AND** the variation or duplicate retains the source alert's layers and profile geometry

### Requirement: Alert Test Workflow Uses Real Matching Path

The system SHALL provide separate editor Preview and Test draft workflows: Preview renders the selected draft alert locally from sample data, while Test draft publishes a validated typed manual event through the central bus and ordinary admission/browser/device paths. Draft payloads and media references are validated before journaling; manual provenance is separate from normal output identity. Alert inventory SHALL provide a corresponding Test saved workflow for the saved alert document. Saved visual targets SHALL come from enabled and reviewed profiles on that document; availability SHALL be checked per destination rather than by alert-set profile state or a required browser connection.

#### Scenario: Preview works without provider or overlay connection

- **WHEN** a management user previews an alert with a built-in or session-edited sample payload
- **THEN** the canvas renders the selected alert and target profile without calling a provider or requiring an overlay client
- **AND** audio and TTS remain muted unless explicitly enabled for preview
- **AND** preview does not dispatch sound to configured live device routes

#### Scenario: Test alert reaches connected selected output

- **WHEN** a management user sends a test for a connected valid enabled and reviewed target profile
- **THEN** the bus consumer admits normalized manual playback for the selected alert and ordinary output
- **AND** configured audio and TTS are included by default unless the user explicitly disables them for the editor session
- **AND** explicit audio follows the alert's output selection, including any available selected device routes
- **AND** logs and history distinguish the item as manually submitted data

#### Scenario: Completed test playback leaves the overlay

- **WHEN** a rendered test instruction reaches its configured duration or reports playback failure
- **THEN** the overlay reports the terminal playback state to the server
- **AND** the terminal instruction is removed from the rendered overlay without waiting for a server response

#### Scenario: Saved alert is tested from alert-set inventory

- **WHEN** a management user chooses Test saved from an alert row
- **THEN** the UI uses the saved alert document and its first built-in sample payload
- **AND** one enabled and reviewed saved target profile sends immediately while multiple enabled and reviewed saved profiles require an explicit target choice
- **AND** alert-set metadata and Browser Source connection state do not remove an enabled and reviewed saved profile from that choice
- **AND** when no visual profile is eligible but included device audio is deliverable, device-only testing is available without selecting a fictitious connected profile
- **AND** success names the delivered profile or device destinations and reference ID
- **AND** failure remains visible with a human-readable cause, next step, and reference ID

#### Scenario: Test send is blocked without connected output

- **WHEN** no browser or desktop visual recipient can receive the selected profile and no included audio layer has an available selected device destination
- **THEN** Test draft or Test saved does not enqueue playback
- **AND** the UI explains how to connect or choose an available output

#### Scenario: Device-only test does not require visual readiness

- **WHEN** included explicit audio has an available selected device destination but the selected visual profile is disconnected, disabled, or needs review
- **THEN** Test draft or Test saved can enqueue device audio without rendering or enabling that visual profile
- **AND** the result identifies the device delivery and any skipped visual destination

#### Scenario: Some selected destinations are unavailable

- **WHEN** a test has deliverable included content on at least one selected destination and other selected destinations are unavailable
- **THEN** healthy destinations receive the test and the result lists unavailable destinations
- **AND** no unavailable destination is replaced by an automatic fallback

#### Scenario: Audio inclusion is disabled

- **WHEN** an operator disables Include audio for the editor session
- **THEN** Test draft emits no explicit audio through either Browser Source or device routes
- **AND** visual and independently controlled TTS inclusion retain their existing semantics

### Requirement: Variation Priority Is Authored As Ordered Groups

The alert editor SHALL present conditional variations in ordered priority groups and SHALL map group order to deterministic saved integer priority while allowing multiple variations to share one priority.

#### Scenario: Priority group is moved

- **WHEN** a user moves a priority group earlier or later and saves
- **THEN** the group's variations receive normalized priorities preserving the displayed group order
- **AND** unchanged sibling groups retain their relative order

#### Scenario: Variation joins an existing priority group

- **WHEN** a user moves a variation into another priority group
- **THEN** it receives the same saved priority as that group's variations
- **AND** its relative chance becomes meaningful within that group when conditions match

#### Scenario: Default alert is displayed

- **WHEN** an event's default alert is shown with its variations
- **THEN** the default remains the fallback rather than a draggable conditional priority group

#### Scenario: Existing default-priority tie remains unchanged

- **WHEN** a saved conditional variation has the same effective priority as the default and the user has not changed group order or membership
- **THEN** the sample explanation includes the default and matching tied variations using current live relative-chance semantics
- **AND** their saved priorities remain unchanged until an explicit group edit normalizes every conditional sibling above the default

### Requirement: Variation Weight Is Presented As Relative Chance

The alert editor SHALL label weight as relative chance and SHALL calculate sample-specific percentages only among enabled matching variations in the highest eligible priority group.

#### Scenario: Multiple top-priority variations match

- **WHEN** two or more enabled variations in the highest eligible group match the selected sample
- **THEN** the editor shows each candidate's percentage from its positive weight and the group's total weight
- **AND** it explains that live selection remains random

#### Scenario: One top-priority variation matches

- **WHEN** exactly one variation in the highest eligible group matches
- **THEN** the editor identifies it as the effective selection with 100 percent relative chance

#### Scenario: No conditional variation matches

- **WHEN** the selected sample matches no enabled conditional variation
- **THEN** the editor reports that the event default is the fallback
- **AND** it does not show a misleading percentage for ineligible variations

### Requirement: Conditions Use Event-Specific Typed Controls

The alert editor SHALL derive condition fields, approved operators, value controls, bounds, and summaries from the selected normalized event type and SHALL persist the existing provider-independent condition contract.

#### Scenario: Numeric event field is configured

- **WHEN** a user selects a numeric field such as raid viewers or cheer amount
- **THEN** the editor offers applicable equals, minimum, maximum, or range operators
- **AND** it renders bounded numeric controls appropriate to the selected operator

#### Scenario: Enumerated event field is configured

- **WHEN** a user selects a field such as subscription tier, status, stream type, or ingest provider
- **THEN** the editor offers approved values through a labelled selection control
- **AND** it does not require raw provider payload entry

#### Scenario: Range is invalid

- **WHEN** a range minimum exceeds its maximum or a required value is missing
- **THEN** save is blocked with a field-specific correction message
- **AND** the last saved conditions remain active

#### Scenario: Unsupported saved condition is preserved read-only

- **WHEN** an existing condition is outside the approved catalog and the user leaves it unchanged
- **THEN** the editor presents it read-only and the server round-trips it unchanged or allows it to be removed
- **AND** the server rejects adding, modifying, or duplicating an unsupported condition without changing the saved alert

### Requirement: Sample Evaluation Explains Variation Selection

The editor SHALL evaluate rule and variation conditions against the selected built-in or session sample without enqueueing playback and SHALL explain eligibility, highest-priority group, relative chance, and fallback. Preview and Test draft SHALL continue targeting the selected alert document rather than running sibling selection.

#### Scenario: Sample payload changes

- **WHEN** a user selects or edits a valid sample payload
- **THEN** the explanation updates from the current draft conditions, priority groups, enabled state, and weights
- **AND** it uses the same condition semantics as live resolution

#### Scenario: Sample payload is invalid

- **WHEN** the session sample does not validate as the selected normalized event type
- **THEN** selection explanation and preview are blocked
- **AND** the editor shows the sample validation error without changing saved alert behavior

#### Scenario: Explanation does not retarget playback

- **WHEN** the sample explanation updates while a default or variation is selected
- **THEN** no playback is enqueued by the explanation
- **AND** Preview renders and Test draft sends the selected alert document rather than a sibling chosen by the explanation

### Requirement: Shared Rule Impact Remains Explicit

The editor SHALL distinguish rule-wide conditions, cooldown, and rule priority from variation-only conditions, priority group, and relative chance.

#### Scenario: Rule-wide setting is edited from a variation

- **WHEN** a user changes a rule-wide condition, cooldown, or rule priority while editing one variation
- **THEN** the editor names that the change affects the default and all sibling variations
- **AND** existing dirty-state and live-impact confirmation rules apply before save

#### Scenario: Variation-only setting is edited

- **WHEN** a user changes the selected variation's conditions, priority group, or relative chance
- **THEN** sibling variation settings remain unchanged
- **AND** the updated selection behavior is reflected in the sample explanation

### Requirement: Channel Point Reward Conditions Support Set Membership

The alert condition contract SHALL support `channelPointReward oneOf <rewardIds>` as exact membership matching against the normalized event `rewardId`. The value SHALL contain 1 through 50 non-empty unique strings, and authoring SHALL restrict `oneOf` to the channel-point reward field in this change.

#### Scenario: Redemption matches one selected reward

- **WHEN** a channel-point redemption event's normalized `rewardId` exactly equals any ID in a rule's `channelPointReward oneOf` value
- **THEN** that condition matches
- **AND** the rule's other conditions continue to use the existing AND semantics

#### Scenario: Redemption is outside the selected set

- **WHEN** a channel-point redemption event's normalized `rewardId` equals no ID in the rule's `oneOf` value
- **THEN** that condition does not match

#### Scenario: Invalid membership condition is rejected

- **WHEN** a caller submits an empty array, more than 50 IDs, a blank ID, a duplicate ID, a non-string member, or a `oneOf` condition for another field
- **THEN** the condition is rejected at the management boundary
- **AND** the previously saved alert remains unchanged

#### Scenario: Existing exact reward condition remains compatible

- **WHEN** an existing alert contains `channelPointReward equals <rewardId>`
- **THEN** the system continues to read, edit, export, restore, and evaluate it without rewriting it to `oneOf`

### Requirement: Reward Authoring Distinguishes Catch-All From Snapshot Selection

The Add alert workflow and focused alert editor SHALL offer `Every custom reward, including future rewards` and `Selected rewards` modes for custom channel-point redemption rules. Catch-all mode SHALL persist no `channelPointReward` condition, while selected mode SHALL persist one `channelPointReward oneOf` condition.

#### Scenario: User creates a shared selected-reward alert

- **WHEN** a user creates a custom channel-point redemption alert in selected mode with two or more catalog rewards
- **THEN** the system atomically creates one disabled starter alert whose rule contains one `channelPointReward oneOf` condition with those stable IDs
- **AND** all selected rewards share that alert's design, cooldown, priority, and variations

#### Scenario: User creates a catch-all alert

- **WHEN** a user creates a custom channel-point redemption alert in catch-all mode
- **THEN** the created rule has no `channelPointReward` condition
- **AND** current and future custom reward redemptions can match it subject to its other conditions

#### Scenario: Select all captures a snapshot

- **WHEN** a user chooses `Select all currently listed` and saves the alert
- **THEN** the rule stores the IDs currently selected from that catalog response
- **AND** a custom reward created later on Twitch is not added to the saved condition automatically

#### Scenario: Selected mode has no rewards

- **WHEN** selected mode contains no reward IDs
- **THEN** the management UI prevents save or creation and explains that at least one reward is required
- **AND** it does not reinterpret the empty selection as catch-all

### Requirement: Reward Picker Uses Current Catalog Metadata Without Owning Identity

The channel-point reward picker SHALL load the linked Twitch catalog when the relevant create or edit control opens, SHALL provide explicit refresh and retry actions, and SHALL use catalog metadata only to present choices. Stable reward IDs SHALL remain the saved matching identity.

#### Scenario: Current rewards are presented for multi-selection

- **WHEN** a connected user's reward picker receives a successful catalog response
- **THEN** it presents each reward's title, cost, and applicable disabled, paused, out-of-stock, and user-input status
- **AND** every returned custom reward remains selectable
- **AND** the user can select or clear multiple rewards before saving

#### Scenario: Catalog refresh reconciles labels

- **WHEN** a user refreshes the picker after a Twitch reward title or status changes
- **THEN** the picker displays the current metadata for the same stable ID
- **AND** the draft condition remains based on the ID rather than the title

#### Scenario: Saved reward cannot be resolved

- **WHEN** a saved reward ID is absent from the current catalog because it was deleted, belongs to a previously linked account, or cannot otherwise be resolved
- **THEN** the picker preserves the ID and labels it as an unavailable reward with its ID visible
- **AND** the system does not remove or replace the selection automatically

#### Scenario: Catalog request fails while editing

- **WHEN** the catalog cannot be loaded because Twitch is disconnected, authorization is insufficient, the channel is ineligible, or the provider is unavailable
- **THEN** the UI presents the corresponding actionable state and retry or reconnect path
- **AND** existing reward conditions remain visible by ID and editable without data loss

### Requirement: Potential Shared Reward Overlap Is Visible But Allowed

The management UI SHALL warn without blocking when a channel-point redemption rule's reward coverage intersects another active rule in the current alert set or when either rule is catch-all. Live resolution SHALL continue to allow every matching active alert to play.

#### Scenario: Selected reward overlaps another active rule

- **WHEN** a user creates or edits a selected-reward rule whose IDs intersect another active selected-reward rule
- **THEN** the UI warns that the alerts may both play for the intersecting reward
- **AND** the user can intentionally save the configuration

#### Scenario: Catch-all overlaps a selected rule

- **WHEN** a catch-all custom-reward rule and an active selected-reward rule coexist in the same set
- **THEN** the UI warns that a selected reward can match both rules
- **AND** the system does not add hidden precedence or deduplication

#### Scenario: Multiple active alerts match at runtime

- **WHEN** a normalized redemption event satisfies two or more active alert rules
- **THEN** the existing resolver behavior allows every matching alert to enter playback

### Requirement: Shared Reward Samples Use Real Matching Semantics

The focused editor SHALL let the user use a selected custom reward as the current session sample, defaulting to the first selected reward when the current sample no longer matches. Preview, condition explanation, and Test draft SHALL continue to use the normalized sample and existing matching paths.

#### Scenario: Selected reward becomes the session sample

- **WHEN** a user chooses a selected catalog reward for testing
- **THEN** the session sample uses that reward's stable ID and available title
- **AND** condition explanation reports the shared rule as matching subject to its other conditions
- **AND** Twitch catalog metadata is not persisted as a new built-in sample

#### Scenario: Sample is outside the selected set

- **WHEN** the current normalized sample has a `rewardId` outside the rule's saved `oneOf` value
- **THEN** condition explanation reports the rule as not matching
- **AND** Preview and Test draft continue targeting the selected alert without rewriting the rule condition or claiming live rule eligibility

#### Scenario: Catch-all uses an arbitrary valid custom reward sample

- **WHEN** the rule is in catch-all mode and the user supplies a valid normalized custom-reward sample
- **THEN** no reward-membership condition prevents that sample from matching

### Requirement: Shared Reward Matching Remains Provider Independent

Shared reward selection SHALL match only the canonical normalized `rewardId` and SHALL NOT add an implicit intake-provider condition or alter Twitch EventSub subscription coverage.

#### Scenario: Direct Twitch and Streamer.bot normalize the same reward

- **WHEN** direct Twitch intake and Streamer.bot intake each produce a valid custom-reward redemption with the same normalized `rewardId`
- **THEN** the same `channelPointReward oneOf` condition produces the same match result for both events

#### Scenario: Runtime subscription remains broad

- **WHEN** direct Twitch intake starts with shared reward alerts configured
- **THEN** it continues to subscribe to broadcaster-level custom reward redemption events
- **AND** selected reward IDs are evaluated locally rather than creating per-reward EventSub subscriptions

### Requirement: Alert Sets Are Fully Managed

The system SHALL allow authorized management users to create, rename, duplicate, save, activate, validate, and delete alert sets while enforcing exactly one active set and retaining at least one set. Alert-set summaries and activation SHALL derive target-profile usage from saved alert documents and SHALL NOT maintain separate set-level profile enablement or review state.

#### Scenario: Inactive valid set is activated

- **WHEN** a management user activates an inactive set with no relevant blockers and at least one enabled alert has an enabled and reviewed target profile
- **THEN** that set becomes the only active set
- **AND** the previous active set remains saved but inactive

#### Scenario: Set has no playable enabled alert profile

- **WHEN** no enabled saved alert has an enabled and reviewed target profile
- **THEN** activation is unavailable
- **AND** the validation summary directs the user to enable and review a profile on an alert

#### Scenario: Activation blockers prevent runtime change

- **WHEN** validation finds a global blocker or a blocker for a profile used by an enabled alert in the selected set
- **THEN** activation is unavailable
- **AND** the validation summary links each blocker to its target profile, event type, and alert correction context

#### Scenario: Saving active-set changes reports live impact

- **WHEN** a user saves changes that affect enabled live outputs in the active set
- **THEN** the system names affected target profiles derived from saved alerts and affected event types before applying the save

#### Scenario: Active or only set cannot be deleted directly

- **WHEN** a user requests deletion of the active set or the only remaining set
- **THEN** deletion is blocked
- **AND** the system offers the applicable activate-another-set or reset-default recovery path

#### Scenario: Alert sets use a compact expandable hierarchy

- **WHEN** a management user opens the Alerts module
- **THEN** alert sets appear as full-width expandable rows with activation, rename, duplicate, and delete actions inline
- **AND** module-level Browser sources are outside the Alert sets region
- **AND** expanding the selected set reveals its alerts with Edit, Test saved, and Enable/Disable actions inline
- **AND** no separate selected-set overview panel is required

#### Scenario: Validation rolls up without duplicating details

- **WHEN** an alert or set has validation blockers, warnings, or review-required state
- **THEN** the affected alert row shows the applicable severity and count
- **AND** the alert-set row derives rolled-up counts from its alerts while they are collapsed
- **AND** only enabled saved profiles contribute profile-review counts, with the same rollup before and after set details load
- **AND** opening an affected alert shows the full messages and correction steps in the focused editor

### Requirement: Alert Sets Use Provider Event And Variation Hierarchy

The system SHALL organize each alert set by provider catalog context, system-defined event type, event default, and conditional variations while using stable IDs for routing and references. Provider catalog context SHALL support authoring and sample payload selection without becoming an implicit runtime eligibility condition.

#### Scenario: Variation is created from event default

- **WHEN** a user creates a variation under an event type
- **THEN** it starts from the event default design and can diverge independently
- **AND** its name needs to be unique only within that parent event type

#### Scenario: Duplicate starts disabled for review

- **WHEN** a user duplicates an alert or variation
- **THEN** the duplicate is saved disabled and marked `Needs review`

#### Scenario: Defaults and variations keep stable editor identities

- **WHEN** alert inventory and focused-editor documents are projected from a stored rule
- **THEN** the event default uses the rule ID as its editor route key
- **AND** each conditional variation uses its variant ID and links to the parent rule ID
- **AND** saving one variation preserves every sibling variation and its independent profile layouts

#### Scenario: Matched variation uses its own saved design

- **WHEN** live or test matching selects a conditional variation
- **THEN** playback loads the editor document keyed by that variation ID
- **AND** it does not substitute the event default's saved design

### Requirement: Alerts Support Landscape And Vertical Target Profiles

The system SHALL provide fixed landscape and vertical target profiles with independent layout, per-profile enablement, validation, safe-area guides, and output status.

#### Scenario: One valid enabled profile permits save

- **WHEN** an alert has at least one valid enabled target profile
- **THEN** the alert can be saved even if another profile is disabled or needs review

#### Scenario: Disabled vertical profile remains editable

- **WHEN** a generated vertical profile is disabled and marked `Needs review`
- **THEN** the user can edit and preview it
- **AND** it does not render live until explicitly enabled and reviewed

### Requirement: Alert Editor Is A Focused Canvas Route

The system SHALL provide a distinct focused editor route with selected-set alert tree search, target-profile switching, free-position canvas, toolbar, layer list, and right inspector.

#### Scenario: User edits geometry through canvas or inspector

- **WHEN** a user positions or resizes a visual layer
- **THEN** canvas manipulation and exact `x`, `y`, `width`, and `height` controls update the same target-profile geometry
- **AND** grid, edge, center, safe-area, zoom, and reset controls remain available

#### Scenario: Unsaved alert switch is guarded

- **WHEN** a user switches set, alert, variation, target profile, or route with unsaved editor changes
- **THEN** the system offers `Save and leave`, `Discard`, and `Cancel`
- **AND** no change is silently lost

#### Scenario: MVP layer scope is enforced

- **WHEN** a user adds a layer
- **THEN** the editor offers Text, Image, Video/GIF, Audio, TTS, and Shape only when simple shape support is implemented
- **AND** custom HTML/CSS/JS, groups, masks, multi-select, and timeline/keyframe editing are not required

### Requirement: Focused Alert Editor Preserves Context And Workspace
The focused alert editor SHALL remain a distinct management route while retaining loaded set and alert context and using the available desktop or tablet viewport.

#### Scenario: Focused editor opens
- **WHEN** a user opens an alert from a selected set
- **THEN** the editor shows a compact breadcrumb containing Alerts, the loaded set name, and the current alert name
- **AND** Back returns to the loaded set rather than trusting stale optional route state

#### Scenario: Wide editor viewport is available
- **WHEN** the editor is rendered on a wide desktop
- **THEN** the focused route is not constrained by the normal 1280px management-content cap
- **AND** alert tree, canvas, and inspector use independently scrollable workspace regions

#### Scenario: Intermediate editor viewport is available
- **WHEN** the editor is between 701 and 980 CSS pixels wide
- **THEN** the canvas and alert tree remain usable
- **AND** the inspector moves to its own full-width workspace row instead of creating an uncontrolled page-length column

#### Scenario: Narrow editor viewport is used
- **WHEN** the editor is 700 CSS pixels wide or narrower
- **THEN** authoring controls are hidden behind the existing clear larger-screen message

### Requirement: Alert Template Variables Match Normalized Event Data
The alert editor SHALL present only variables relevant to the selected normalized event type and SHALL render those variables consistently in preview, test, and live playback.

#### Scenario: Event actor name is inserted
- **WHEN** a user inserts `User name`
- **THEN** the editor writes `{userName}`
- **AND** live playback resolves it from the normalized event actor display name
- **AND** legacy saved `{actor.displayName}` templates continue to render without appearing as a second user-facing actor-name choice

#### Scenario: Event-specific variables are offered
- **WHEN** the editor loads an alert event type
- **THEN** its variable picker contains only the approved aliases that describe useful data for that event
- **AND** gift alerts distinguish recipient and gifter names
- **AND** broadcaster/system events do not show `User name`
- **AND** generic amounts, internal IDs, raw timestamps, arbitrary metadata, choices, and outcomes are not offered

#### Scenario: Template context is consistent
- **WHEN** an approved variable is rendered in local preview, server test send, or live playback
- **THEN** every path resolves it through the same normalized template-context mapping
- **AND** a nullable value renders as empty text

#### Scenario: Saved template uses a compatibility key
- **WHEN** a saved template contains a previously supported key that is no longer offered for insertion
- **THEN** preview, test, and live playback continue to resolve that key
- **AND** the compatibility key does not appear in the variable picker

### Requirement: Alert Text Layers Support Validated Typography
The system SHALL allow authorized management users to configure a text layer's local font preset, font size, font weight, line height, horizontal alignment, vertical alignment, text color, and optional text shadow through bounded provider-independent fields.

#### Scenario: Text typography is saved
- **WHEN** a user changes valid typography values and saves the alert
- **THEN** the values persist on the selected text layer
- **AND** they remain shared while landscape and vertical profiles retain independent geometry

#### Scenario: Unsupported font is submitted
- **WHEN** an alert document contains an unknown font preset or external font value
- **THEN** boundary validation rejects the document
- **AND** no external font resource is requested

#### Scenario: Typography value is outside bounds
- **WHEN** a size, weight, line height, color, or shadow value is invalid or outside its approved bounds
- **THEN** save is blocked with a field-specific correction message

### Requirement: Alert Text Layers Support Simple Box Styling
The system SHALL allow a text layer to configure a bounded background color, padding, corner radius, and optional box shadow within its existing layer geometry.

#### Scenario: Text background is configured
- **WHEN** a user applies valid text-box styling
- **THEN** the canvas treats the saved geometry as the outer styled box
- **AND** padding and text alignment render inside that box

#### Scenario: Box styling is cleared
- **WHEN** a user removes background and shadow styling and returns padding and radius to zero
- **THEN** the layer renders without a visible box treatment
- **AND** its text template and geometry are preserved

### Requirement: Styled Alerts Render Consistently Across Workflows
The system SHALL derive editor canvas, local preview, Test draft, Test saved, and live browser-source presentation from the same validated style contract.

#### Scenario: Styled alert is previewed and sent
- **WHEN** a saved or draft styled alert is rendered in local preview and the saved alert is sent through the test path
- **THEN** typography, colors, alignment, padding, radius, and shadows match the selected profile design
- **AND** live resolution does not introduce raw CSS or provider-specific presentation data

#### Scenario: Production styling cannot be rendered
- **WHEN** a styled layer cannot be safely rendered in production
- **THEN** the overlay fails closed and transparent
- **AND** the operator receives actionable diagnostics without viewer-visible error content

### Requirement: Existing Alert Appearance Is Preserved
Existing text layers SHALL receive explicit compatibility defaults that preserve the pre-change fixed text appearance when stored documents are migrated or parsed.

#### Scenario: Existing alert document is loaded
- **WHEN** a stored text layer has no style fields
- **THEN** parsing supplies the compatibility typography and box defaults
- **AND** the alert remains visually equivalent before the user changes its style

#### Scenario: Existing alert is saved after upgrade
- **WHEN** a user saves an upgraded existing alert
- **THEN** its explicit style fields are persisted in the current schema
- **AND** backup and restore round-trip those fields without loss

### Requirement: Style Controls Remain Focused And Accessible
The focused editor SHALL expose style controls only for a selected text layer using labelled native inputs and SHALL preserve keyboard authoring, dirty-state, undo, redo, and validation behavior.

#### Scenario: Non-text layer is selected
- **WHEN** a selected layer does not support text or box styling
- **THEN** text-style controls are not shown
- **AND** the layer's existing applicable controls remain available

#### Scenario: Style edit is undone
- **WHEN** a user changes a style value and invokes Undo
- **THEN** the prior validated style is restored in both the form and canvas
- **AND** Redo can reapply the change

#### Scenario: Major layer section is collapsed
- **WHEN** a user toggles a major selected-layer editor section
- **THEN** its controls hide or reappear through a keyboard-accessible native disclosure
- **AND** collapsing the section does not change draft alert data

#### Scenario: Multiple enabled profiles require review
- **WHEN** an alert already has multiple enabled profiles marked `Needs review`
- **THEN** the user can mark and save each profile as reviewed incrementally
- **AND** the system still rejects newly enabling any profile that remains `Needs review`

#### Scenario: Selected profile requires review
- **WHEN** the selected target profile is marked `Needs review`
- **THEN** its warning bar above the canvas exposes a keyboard-accessible `Mark reviewed` action
- **AND** activating the action updates only the selected profile's draft review state
- **AND** the editor remains unsaved until the user invokes the existing `Save` action
- **AND** the warning and inline action are hidden after the profile is marked reviewed

### Requirement: Focused Editor Can Create Simple Shape Layers
The focused alert editor SHALL offer Shape as a layer type and SHALL create a rectangular solid-fill visual layer using validated defaults and service-owned identity.

#### Scenario: Shape layer is added
- **WHEN** a user chooses Shape from the Add layer control
- **THEN** a visible shape with default name, fill, geometry, order, visibility, and preset animation is added and selected
- **AND** the new layer participates in the current alert's dirty state, undo, and redo history

#### Scenario: Shape cannot be created
- **WHEN** layer creation fails
- **THEN** no partial layer or profile layout is retained
- **AND** the editor shows a human-readable cause, next step, and reference ID when available

### Requirement: Shape Layers Use Standard Layer Authoring
Authorized management users SHALL be able to rename, show or hide, position, resize, reorder, animate, duplicate, and delete a shape layer and SHALL be able to set one validated solid fill.

#### Scenario: Shape fill is changed
- **WHEN** a user selects a valid color and saves the alert
- **THEN** the normalized fill persists on the shared shape layer
- **AND** landscape and vertical profiles retain their independent shape geometry

#### Scenario: Shape is copied
- **WHEN** design copy, profile copy, alert duplication, or variation duplication includes a shape layer
- **THEN** the shape fill and layer settings are preserved
- **AND** copied profile geometry follows the existing copy and review-state rules

#### Scenario: Unsupported fill is submitted
- **WHEN** a shape contains a gradient, arbitrary CSS, external SVG, or invalid color
- **THEN** boundary validation rejects the value
- **AND** the previous saved shape remains unchanged

### Requirement: Shape Layers Render Consistently
Shape layers SHALL render from the same validated fill, profile geometry, order, visibility, and preset animation in editor canvas, local preview, Test draft, Test saved, and live browser-source output.

#### Scenario: Shape is behind text
- **WHEN** a visible shape has lower layer order than a text layer
- **THEN** editor and production output render the shape behind the text

#### Scenario: Shape is hidden
- **WHEN** a shape layer is saved with visibility disabled
- **THEN** local preview, Test draft, Test saved, and live output omit the shape
- **AND** the editor layer list retains it for later editing

### Requirement: Saved Shape Layers Remain Portable
Shape layers SHALL round-trip through editor persistence, schema migration, configuration backup, and configuration restore without requiring a media asset or external resource.

#### Scenario: Backup containing a shape is restored
- **WHEN** a valid configuration backup containing shape layers is restored
- **THEN** each shape retains its fill and standard layer settings
- **AND** restored output requires no asset relinking for the shape

### Requirement: Grouped Expanded Event Creation
The alert-management UI SHALL allow users to create alerts for every event in the expanded canonical catalog and SHALL group related choices under Subscriptions, Hype Train, Polls, Predictions, and Stream.

#### Scenario: User creates an expanded event alert
- **WHEN** a user opens the new-alert workflow
- **THEN** the expanded event types are presented in their approved groups with human-readable labels
- **AND** selecting one creates an alert for that exact canonical type

#### Scenario: Existing and starter sets are loaded
- **WHEN** the expanded event catalog is deployed
- **THEN** existing alert sets remain unchanged
- **AND** starter-set creation does not automatically add the expanded event alerts

### Requirement: Expanded Event Samples
Every expanded event type SHALL provide built-in normal and edge-case sample payloads that validate against its normalized event schema and can use the existing preview and send-test workflows.

#### Scenario: User previews an expanded event
- **WHEN** a user opens an expanded event alert and selects a built-in sample
- **THEN** the sample exposes normalized fields appropriate to that event type
- **AND** local preview and send-test construct the same canonical event shape used by live intake after sample construction

#### Scenario: Gift samples explain event frequency
- **WHEN** a user reviews gift-subscription or community-gift samples
- **THEN** the UI distinguishes per-recipient gift events from aggregate community-gift events

### Requirement: Expanded Normalized Conditions
The alert condition editor SHALL expose useful scalar normalized fields for the expanded event type and SHALL NOT expose arbitrary raw provider metadata.

#### Scenario: Event-specific conditions are edited
- **WHEN** a user edits conditions for a gift, Hype Train, poll, prediction, or stream alert
- **THEN** the editor offers applicable normalized tier, count, level, progress, total, status, or stream-type fields
- **AND** unavailable fields for that event type are not offered

#### Scenario: Ingest-provider restriction remains available
- **WHEN** a user edits any expanded Twitch-origin alert
- **THEN** the existing optional direct-Twitch or Streamer.bot ingestion-provider restriction remains available

### Requirement: Dormant Curated Starter Theme Catalog Is Bounded And Universal
The dormant materialization module SHALL retain exactly the `clean-signal`, `bold-pop`, and `neon-terminal` curated starter themes, SHALL default direct materialization to `clean-signal`, and SHALL support every canonical event type with landscape `1920x1080` and vertical `1080x1920` profiles. Themes SHALL contain only text and solid-fill shape layers and SHALL NOT introduce assets, dependencies, migrations, external fonts, arbitrary CSS/HTML/JS, marketplace/download behavior, or persistent theme linkage. Active alert creation and editing SHALL NOT expose or invoke this catalog.

#### Scenario: Dormant catalog is exercised directly
- **WHEN** direct module coverage materializes a starter theme for any canonical event type
- **THEN** all three themes are available with Clean Signal identified as the default
- **AND** each theme provides valid landscape and vertical output

#### Scenario: Theme output is bounded
- **WHEN** a theme is materialized
- **THEN** its composition contains only text and solid-fill shape layers
- **AND** no asset, external resource, arbitrary presentation code, or saved theme reference is required

### Requirement: Curated Theme Blueprints Preserve Approved Visual Treatments
The materializer SHALL use a 2.5% internal inset, an eyebrow in the upper 20–25% of its panel, and the remaining panel area for the message. Clean Signal SHALL use translucent navy `#07111DDE`, cyan `#53D8FBFF` accent, system sans 56px/800 message, fade 300ms ease-out, and panels `(15,66,70,22)%` landscape and `(9,66,82,18)%` vertical. Bold Pop SHALL use axis-aligned magenta `#EF3F8FFF`, cyan `#16D9D2FF`, and yellow `#FFD34EFF` blocks behind dark `#171321F2`, rounded sans 64px/800 message, scale 300ms ease-out, and unrotated overlapping rectangles around `(18,67,64,20)%` landscape and `(11,64,78,20)%` vertical. Neon Terminal SHALL use near-black `#020805F2`, green `#31F577FF` top rule and shadow, monospace 52px/700 message, slide-up 300ms ease-out, and panels `(14,66,72,20)%` landscape and `(8,64,84,20)%` vertical.

#### Scenario: Selected theme is materialized
- **WHEN** Clean Signal, Bold Pop, or Neon Terminal is selected
- **THEN** the generated text, shapes, colors, typography, animation, and profile geometry match that theme's approved treatment
- **AND** Bold Pop's blocks remain axis-aligned and unrotated

### Requirement: Theme Materialization Is Deterministic And Validated
The system SHALL materialize a selected starter theme deterministically and idempotently, SHALL derive stable layer identity and order from the document identity, theme ID, and semantic role, and SHALL return output validated by the alert editor document schema. Fixed-profile geometry SHALL use explicit target layouts, integer scaling/rounding, and remain in bounds.

#### Scenario: Same input is materialized twice
- **WHEN** the same document identity, canonical event input, and theme ID are materialized twice
- **THEN** the outputs have the same layer IDs, order, and content
- **AND** each output validates as an alert editor document

### Requirement: Alert Lists Use Canonical Event-Type Disclosures
Alert Sets and focused-editor navigation SHALL organize alert rows into collapsible canonical event-type groups, SHALL retain multiple defaults per event, and SHALL nest each variation beneath its owning default without creating persisted event-group records.

#### Scenario: Event contains multiple defaults and variations
- **WHEN** an alert set contains multiple default rules for one event and those defaults own variations
- **THEN** one event disclosure contains every default
- **AND** each variation appears beneath only its owning default
- **AND** rule and variation IDs remain the editor route identities

#### Scenario: Canonical event has no alert
- **WHEN** the canonical event catalog contains an event type with no stored default
- **THEN** its collapsed event group is available with zero counts when Show unused event types is enabled
- **AND** it offers an Add alert action preselected to that event type

#### Scenario: Stored event is unknown to the catalog
- **WHEN** stored alert rows contain an event type absent from the current canonical catalog
- **THEN** those rows remain visible under an `Other` catalog group
- **AND** no default or variation is deleted or hidden because its event is unknown
- **AND** the unknown group offers no event-scoped creation action
- **AND** creation, persistence, editor documents, and runtime matching remain restricted to canonical event types

### Requirement: Event Headers Summarize Existing Alert State
Each event header SHALL derive default, variation, enabled, and highest validation-status summaries from the current inventory rows and validation issues and SHALL NOT introduce event-level runtime enablement.

#### Scenario: Event group is collapsed
- **WHEN** a non-empty event group is collapsed
- **THEN** its header shows default and variation counts, enabled count, and highest blocker, warning, review-required, or valid state
- **AND** full issue details remain available from the affected alert editor

#### Scenario: Conditional variation summary is shown
- **WHEN** a variation has condition, priority-group, or relative-chance context
- **THEN** its row formats saved conditions with the existing condition-summary function
- **AND** derives saved sibling priority groups with the existing priority-group builder
- **AND** displays saved relative weight with wording that the result depends on the sample's eligible alerts
- **AND** this grouping capability does not calculate a second matching or playback-probability result

#### Scenario: Management inventory supplies summary inputs
- **WHEN** the set-detail inventory is returned
- **THEN** each flat row includes saved conditions, weight, and priority with defaults of `[]`, `1`, and `null`
- **AND** only the management inventory event value supports defensive unknown strings
- **AND** no new endpoint, nested group model, migration, or persisted grouping record is introduced

#### Scenario: User looks for event enablement
- **WHEN** an event group header is rendered
- **THEN** it exposes no event-level enable or disable control
- **AND** each default and variation retains its existing individual enabled state and action

### Requirement: Group Search And Filters Preserve Ownership Context
Search and filters SHALL operate over complete event groups, SHALL preserve the owning default when a variation matches, and SHALL force matching groups open without overwriting manual disclosure state.

#### Scenario: Variation alone matches search
- **WHEN** a search term matches one variation but not its default name
- **THEN** the result shows that variation beneath its owning default context
- **AND** unrelated siblings may remain filtered out

#### Scenario: Filters are cleared
- **WHEN** active search or filters temporarily force matching groups open and the user clears them
- **THEN** the user's prior manual expanded/collapsed state is restored

#### Scenario: Nothing matches
- **WHEN** no event or alert row matches active search and filters
- **THEN** the surface names that no alerts match
- **AND** it offers a Clear filters action without replacing the loaded set

### Requirement: Event-Grouped Mutations Preserve Existing Semantics And Focus
Event grouping SHALL reuse current empty-default creation, source-copy duplicate and variation, reset, enable/disable, preview, test, and delete behavior and SHALL restore useful keyboard focus after a row is created, duplicated, or deleted.

#### Scenario: Alert is created from an event group
- **WHEN** a user chooses Add alert from an event group and creation succeeds
- **THEN** the empty-alert workflow creates the default for that event
- **AND** the owning group expands and focus moves to the new row

#### Scenario: Alert is created from the global action
- **WHEN** a user chooses the global Add alert action and creation succeeds
- **THEN** Alert Sets refreshes without navigating to the editor
- **AND** the owning group expands and focus moves to the new row

#### Scenario: Default or variation is duplicated
- **WHEN** a user duplicates an alert row
- **THEN** the existing default-versus-variation copy semantics remain unchanged
- **AND** the owning group expands and focus moves to the returned duplicate

#### Scenario: Focused row is deleted
- **WHEN** deletion succeeds for the currently focused row
- **THEN** focus moves to the next sibling, previous sibling, or owning event header in that order
- **AND** existing destructive confirmation and live-impact behavior remain unchanged

### Requirement: Event Disclosures Use Supported Accessible Layouts
Event disclosures SHALL use native keyboard-operable controls and ordinary semantic row content, SHALL retain usable Alert Sets actions at its narrow breakpoint, and SHALL preserve the focused editor's larger-screen requirement.

#### Scenario: Keyboard user toggles an event
- **WHEN** keyboard focus is on an event disclosure and the user presses Enter or Space
- **THEN** the event content expands or collapses
- **AND** Tab reaches only currently visible row actions
- **AND** no custom tree or treegrid keyboard model is required

#### Scenario: Alert Sets uses a narrow viewport
- **WHEN** Alert Sets crosses its existing narrow-layout breakpoint
- **THEN** grouped alert rows stack their identity, status, profiles, summaries, and actions without horizontal page scrolling

#### Scenario: Focused editor viewport is unsupported
- **WHEN** the focused editor is opened below its supported workspace width
- **THEN** the existing larger-screen requirement remains visible and actionable
- **AND** this change does not compress the canvas or add a mobile editor drawer

### Requirement: Event Group Data States Remain Actionable
Grouped alert surfaces SHALL preserve explicit loading, request-error, empty-set, and empty-event states using existing management feedback patterns.

#### Scenario: Set detail fails to load
- **WHEN** the grouped inventory or editor navigation cannot load set detail
- **THEN** the existing actionable error presentation provides cause, next step, retry, and reference ID when available

#### Scenario: Set has no stored alerts
- **WHEN** a valid alert set contains no stored alert rows
- **THEN** canonical event groups remain available for creation
- **AND** the surface does not present the set as an unrecoverable empty state

### Requirement: Alert Sample Preview And Tests Describe Their Effects

The management UI SHALL distinguish text-only saved sample inspection, local draft preview, draft delivery testing, and saved delivery testing using accurate accessible names and compact destination summaries.

#### Scenario: Saved sample message is inspected

- **WHEN** a user opens Sample message from an alert inventory row
- **THEN** the dialog explains that it shows sample text rather than the rendered design
- **AND** opening or closing it does not enqueue playback or play media

#### Scenario: Draft is previewed locally

- **WHEN** a user chooses Preview in the focused editor
- **THEN** persistent help identifies it as local and governed by the current preview audio and TTS options
- **AND** it does not dispatch media to configured live device routes

#### Scenario: Draft or saved alert is tested

- **WHEN** a user chooses Test draft in the editor or Test saved in inventory
- **THEN** the action uses the named draft or saved input respectively
- **AND** a compact summary names selected browser profiles, selected device destinations, and included audio or TTS where exposed by the existing contract
- **AND** unavailable destinations and correction actions remain visible without exposing route keys or secret URLs

### Requirement: Alert Profiles Share One Editor Draft

Landscape and Vertical selection SHALL change editor view state while preserving one shared unsaved alert document, its priority and content edits, and its undo and redo history.

#### Scenario: User edits both profiles before saving

- **WHEN** a user edits Landscape, switches to Vertical, edits Vertical, and returns to Landscape
- **THEN** no profile-switch save or discard prompt appears
- **AND** both profile edits remain in the shared draft with Unsaved visible
- **AND** switching does not enable or mark either profile reviewed

#### Scenario: Shared draft is saved or reverted

- **WHEN** the user explicitly saves or reverts after editing either profile
- **THEN** Save persists both profiles and Revert restores both profiles from the saved document
- **AND** switching profiles does not autosave

#### Scenario: User leaves the editor with a dirty draft

- **WHEN** a user navigates to another alert or management route with unsaved changes, including after a failed save
- **THEN** the existing dirty-navigation safeguard remains active

### Requirement: Alert Editor Summarizes Configuration Readiness

The focused editor SHALL present one compact Live readiness summary derived from current draft and saved-set facts, and SHALL distinguish configuration readiness from output connectivity or delivery evidence.

#### Scenario: Configuration has a correction

- **WHEN** blockers, an intended profile requiring review or enablement, a disabled alert, or an inactive set prevent configuration readiness
- **THEN** the summary names the highest-priority correction in that order
- **AND** provides one keyboard-operable action that focuses or opens the existing control or activation flow
- **AND** set activation continues through dirty navigation and existing impact confirmation

#### Scenario: Optional profile is disabled

- **WHEN** one valid reviewed enabled profile is intended and another profile is disabled or unreviewed
- **THEN** the optional profile does not prevent configuration readiness
- **AND** the system does not silently review or enable it

#### Scenario: Draft is configuration-ready

- **WHEN** the current draft satisfies known configuration prerequisites
- **THEN** the summary states whether the ready configuration is unsaved
- **AND** it does not claim that outputs are connected or real delivery succeeded
- **AND** unknown or stale evidence never produces an authoritative live-delivery claim

### Requirement: Alert Inventory Presents Primary And Secondary Actions Once

Each alert row SHALL keep Edit, Test saved, and Enable or Disable inline and SHALL expose Sample message, eligible Add variation, Duplicate, Reset, and Delete exactly once through an anchored More menu at all supported widths. The menu SHALL overlay scrolling content without changing row dimensions or being clipped by the inventory container.

#### Scenario: User operates row actions

- **WHEN** a keyboard user navigates an alert row at desktop or narrow width
- **THEN** each eligible secondary action appears once in the active accessibility tree
- **AND** More actions support arrow, Home, End and Escape keys and restore focus after dismissal, dialogs and mutations

#### Scenario: Row content needs additional space

- **WHEN** an alert has a long name, validation summary, or multiple test profiles
- **THEN** row content and actions wrap without hiding primary actions
- **AND** default and variation rows retain their correct eligibility and disabled states

### Requirement: Reward Conditions Use Catalog-Backed Readable Summaries
Alert condition summaries SHALL use the existing typed local reward catalog once per page context and SHALL preserve stored reward identifiers.

#### Scenario: Reward title is available
- **WHEN** a stored reward identifier matches a loaded catalog entry
- **THEN** the condition summary shows the reward title without changing the stored condition

#### Scenario: Reward title is unavailable
- **WHEN** the catalog cannot load or the stored identifier has no matching entry
- **THEN** the condition summary shows `Unavailable reward` and retains the identifier in secondary diagnostic details

### Requirement: Enabled Alert Attention Respects Rule And Route Semantics
The server SHALL derive Home alert-configuration attention from enabled default and variation inventory entries, intended visual profiles, route intent, and existing validation results, while preserving the active overview's existing zero-enabled-rules boundary.

#### Scenario: Enabled child variation needs attention
- **WHEN** the default variant is disabled but an enabled child variation requires configuration review
- **THEN** the alert appears in Home attention

#### Scenario: Unused visual profile needs review
- **WHEN** an enabled alert has one usable intended visual profile and an unused profile remains unreviewed
- **THEN** the unused profile alone does not place the alert in attention

#### Scenario: Route is device-only
- **WHEN** an enabled alert routes only resolved device audio and has no intended visual output
- **THEN** missing visual profiles alone do not mark the alert broken

#### Scenario: Saved configuration cannot be read
- **WHEN** an enabled alert document is missing, unreadable, or cannot be evaluated safely
- **THEN** the summary reports attention or unavailable and never an all-clear

#### Scenario: Editor readiness follows the current draft
- **WHEN** an operator changes the enabled profiles, content, or output destinations in the alert editor
- **THEN** readiness is derived from the current draft rather than retained inventory targets or saved validation issues

#### Scenario: Saved editor facts are reconciled
- **WHEN** an alert document saves successfully
- **THEN** the editor refreshes saved set facts without discarding edits made while the save was in flight

#### Scenario: Enabled content is empty
- **WHEN** an enabled alert has no visible browser content and no resolved device audio
- **THEN** Home and the editor require review instead of reporting configuration ready

#### Scenario: Device-only audio is configured
- **WHEN** an enabled alert has resolved device audio, no browser output, and no enabled visual profile
- **THEN** Home and the editor do not require a visual profile solely for that route

#### Scenario: Browser and device outputs are mixed
- **WHEN** resolved audio targets a device and Browser Source while an enabled browser profile still needs review
- **THEN** Home and the editor keep the browser-profile review requirement

### Requirement: Configured Event Types Are Primary In Grouped Alert Surfaces
Alert Sets and focused-editor navigation SHALL initially display event groups containing at least one configured alert and SHALL provide an explicit unchecked Show unused event types control that reveals the complete canonical catalog without changing stored alert data, selection, or drafts.

#### Scenario: Configured and unused events are loaded
- **WHEN** a set contains alerts for only some canonical event types
- **THEN** the default grouped view shows each event with a stored default or variation
- **AND** disabled-only and invalid configured groups remain visible with their warnings
- **AND** unused canonical event groups remain hidden until Show unused event types is enabled

#### Scenario: Search has no matches
- **WHEN** search or filters match no configured alert after event visibility is determined from the unfiltered inventory
- **THEN** the surface explains that no alerts match
- **AND** it offers the existing filter-clearing action instead of treating configured groups as unused

#### Scenario: Unused events are revealed
- **WHEN** Show unused event types is enabled
- **THEN** every canonical event group appears in catalog order
- **AND** turning it off does not discard editor drafts or change the selected alert

#### Scenario: Alert set is completely empty
- **WHEN** a valid alert set contains no stored alerts
- **THEN** the surface presents a concise create-alert action
- **AND** it retains access to Show unused event types and the complete catalog

#### Scenario: Alert is created in an unused event
- **WHEN** creation succeeds for a formerly unused event type
- **THEN** that event becomes visible in the default grouped view
- **AND** the Add alert flow remains able to choose every supported canonical event type regardless of current visibility

### Requirement: Alerts Support Media-Synchronized Duration
The system SHALL let an Alert use `media` or `custom` duration mode and SHALL default newly created Alerts to `media` while treating an absent persisted mode as `custom`.

#### Scenario: Longest visible timed layer wins
- **WHEN** a Media-mode Alert references multiple visible audio or video assets
- **THEN** its effective duration SHALL equal the longest positive stored duration up to 120000 milliseconds
- **AND** images, GIFs, hidden layers, and TTS SHALL NOT contribute

#### Scenario: Media duration is unavailable
- **WHEN** no eligible Alert asset has positive stored duration
- **THEN** the Alert SHALL use 5000 milliseconds
- **AND** the editor SHALL show a fallback warning without changing the selected mode

#### Scenario: Operator selects Custom
- **WHEN** an operator selects Custom duration
- **THEN** the editor SHALL enable the bounded duration field
- **AND** preview, save, test, and live playback SHALL use that custom value

### Requirement: Alert Editor Authors Local Audio Fades
The system SHALL expose independent Fade in and Fade out controls for Alert audio layers and enabled video soundtracks.

#### Scenario: Fade is enabled
- **WHEN** an operator enables a previously disabled fade
- **THEN** its editable duration SHALL default to 500 milliseconds
- **AND** the unsaved preview SHALL apply the requested envelope

#### Scenario: Legacy Alert is opened
- **WHEN** a stored Alert lacks duration-mode or fade fields
- **THEN** the editor SHALL present Custom duration and disabled fades while preserving its existing duration and volume

### Requirement: Alert Editor Uses Percentage Media Volume
The system SHALL present Alert audio-layer and enabled video-soundtrack volume as a percentage from 0% through 200% while persisting normalized gain from 0 through 2.

#### Scenario: Operator amplifies local media
- **WHEN** an operator sets an Alert media source to 200%
- **THEN** preview and saved playback SHALL use normalized gain 2
- **AND** the editor SHALL restore the value as 200%

### Requirement: Alerts Can Trigger On External Events
Alert rules SHALL be able to select an exact configured external event identity in addition to canonical event types. External-event alerts SHALL apply the existing alert moderation policy to viewer-controlled text.

#### Scenario: Custom Streamer.bot event plays an alert
- **WHEN** an enabled alert selects Streamer.bot source `General` type `Custom` with a configured identity and that event arrives
- **THEN** the Alerts consumer admits the alert and renders its allowlisted variables

#### Scenario: Unsubscribed external identity
- **WHEN** a user saves an alert for an external identity that no active source subscribes to
- **THEN** management shows the missing setup and links to provider configuration without expanding subscriptions

#### Scenario: Payload text is moderated
- **WHEN** an external event summary contains blocked viewer text
- **THEN** the existing moderation outcome applies before playback

### Requirement: External Event Alerts Offer Only Allowlisted Variables
External-event alerts SHALL offer only `{summary}` (the existing sanitized, 256-character external summary), `{userName}` (a bounded, sanitized string from the payload's `user.name` or `userName`, empty when absent) and `{eventType}`. Raw external payload fields SHALL NOT be offered or rendered.

#### Scenario: Payload has extra fields
- **WHEN** an external event payload includes fields such as `url` or `file`
- **THEN** the variable picker does not offer them and playback does not render them

### Requirement: Alert Configuration Has One Write Path
Alert configuration writes SHALL go only through the Alert Set management routes, which commit through the Alert Set aggregate mutation store, so no Alert rule exists without its editor document. The server SHALL NOT register the legacy routes `/alerts/rules` and `/alert-collections`, under any method or sub-path. Requests to them SHALL get the server's normal 404 response for an unknown route, with no special stub, and SHALL NOT change stored Alert configuration.

This removal is an intentional public route change approved by the maintainer on 2026-12-14, not a simplification under the `project-complexity-management` requirement "Simplification Preserves Runtime Behavior". The maintainer accepted that callers outside the repository, such as Streamer.bot actions or Stream Deck buttons, were not checked. `GET /alerts/activation` and `POST /alerts/test` are unaffected.

#### Scenario: Retired rule route
- **WHEN** an authenticated management client sends `GET /alerts/rules` or `POST /alerts/rules`
- **THEN** the server answers `404` with its normal unknown-route body
- **AND** the stored Alert rules are unchanged

#### Scenario: Retired collection route
- **WHEN** an authenticated management client sends `PATCH /alert-collections/<set id>/enabled`
- **THEN** the server answers `404` with its normal unknown-route body
- **AND** the stored Alert Sets are unchanged

#### Scenario: Alert Set rename uses the aggregate
- **WHEN** a management user renames an Alert Set
- **THEN** the new name is committed through the Alert Set aggregate mutation store, guarded by the stored set
- **AND** the set keeps its active or inactive state

#### Scenario: Alert write lost a race
- **WHEN** an Alert Set command or an Alert editor save commits after the set or alert it read has changed
- **THEN** nothing is written and the request gets `409` with code `ALERT_CONFIGURATION_CHANGED` and a message telling the operator to refresh and retry
- **AND** an editor save also records the failure, with a reference ID, as the alert's editor error

#### Scenario: First Alert call creates a set
- **WHEN** the first Alert call on a profile with no Alert Sets creates a set
- **THEN** the active starter set is created first and the new set is created inactive
- **AND** the profile has exactly one active Alert Set, so configuration backup can export
- **AND** a first set named like the starter (`Default`, compared case-insensitively) is rejected as a name conflict, because the starter already holds that name

#### Scenario: Activation read remains
- **WHEN** an authenticated management client sends `GET /alerts/activation`
- **THEN** the server answers `200` with the active Alert Set and the individually disabled rules

### Requirement: Alert Editor Saves Run One At A Time Through A Live Review
The focused editor SHALL run at most one save flow at a time, from the first status check to the last refresh. Before saving a draft that can change live output, it SHALL fetch the alert set's current status and, when the set is active, SHALL ask the user to review the event, profiles and audio outputs affected before sending the save with live impact confirmed. The review SHALL keep the facts it opened with until it closes. A save requested from the unsaved-changes guard SHALL follow the same review, and the user SHALL leave only after the save succeeds. A save that fails or is not sent SHALL leave the draft, its Unsaved state and the current route unchanged, and a save refused from the unsaved-changes guard SHALL state the reason.

#### Scenario: Review is cancelled
- **WHEN** the user cancels the live review
- **THEN** no save request is sent and the draft stays unsaved
- **AND** the next Save opens the review again

#### Scenario: Review is cancelled while leaving
- **WHEN** the user chose Save and leave and then cancels the live review
- **THEN** no save request is sent, the route does not change and the unsaved-changes guard stays open
- **AND** the guard says that the review was cancelled

#### Scenario: Second save while one is running
- **WHEN** Save is activated again, or Save and leave is chosen, while a save flow is checking, reviewing or saving
- **THEN** no second status check or save request is sent
- **AND** a Save and leave is refused with a message that another save is in progress, and the first flow can still finish

#### Scenario: Live status cannot be checked
- **WHEN** the alert set's status request fails
- **THEN** no save request is sent and the failure names the status check and its next step

#### Scenario: Save fails
- **WHEN** a save request fails
- **THEN** the draft is kept and the next Save sends the same document

#### Scenario: Leaving an alert that is not live
- **WHEN** the user chooses Save and leave and the set is not active
- **THEN** one save is sent without live-impact confirmation and the route changes after it succeeds

#### Scenario: Server requires a review
- **WHEN** a save without confirmation is refused because the server found live impact
- **THEN** the review opens with the server's message and no error
- **AND** confirming sends the draft in the editor with live impact confirmed

#### Scenario: Draft is edited before the server requires a review
- **WHEN** the draft is edited while a save without confirmation is running, and the server then refuses that save because it found live impact
- **THEN** the review describes the edited draft
- **AND** confirming sends the edited draft, not the one that was refused

#### Scenario: Draft became invalid before the review was confirmed
- **WHEN** the user confirms the review of a Save and the draft has an invalid condition or style
- **THEN** no save request is sent and the review shows the reason and how to correct it

#### Scenario: Draft became invalid before a leaving review was confirmed
- **WHEN** the user confirms the review of a Save and leave and the draft has an invalid condition or style
- **THEN** no save request is sent, the review closes and the unsaved-changes guard shows the reason

#### Scenario: Draft is edited while the status check runs
- **WHEN** the draft is edited after Save was pressed and the set turns out not to be active
- **THEN** the save sends the draft as it was when Save was pressed
- **AND** the later edit stays unsaved

#### Scenario: Set status refreshes after a reviewed save
- **WHEN** a reviewed save has succeeded and the set status is still refreshing
- **THEN** the review still lists the profiles and audio outputs it opened with

### Requirement: Alert Editor Session Lives Outside React
A plain session SHALL own one open alert's loading, draft and history, save flow, and the single lock that saving, a draft test and a design copy share, and SHALL publish them as one snapshot. The editor page SHALL subscribe to that snapshot and render it. Opening another alert SHALL start a new session, and an answer to a load, a save or a design copy that arrives for a closed session SHALL NOT change the page.

#### Scenario: Save answers after another alert was opened
- **WHEN** a save request answers after the user discarded and opened another alert
- **THEN** the open alert stays Saved with its own content, no save message appears, and Revert and Undo stay unavailable

#### Scenario: Design copy answers after another alert was opened
- **WHEN** a design copy's source loads after another alert was opened
- **THEN** the open alert's draft is unchanged and the copy dialog is closed

#### Scenario: One operation at a time
- **WHEN** a save, a draft test or a design copy is running
- **THEN** starting another of them does nothing until it finishes

#### Scenario: Page is remounted
- **WHEN** React unmounts and remounts the page, as StrictMode does in development
- **THEN** the first session's answers are dropped and the second loads the alert

### Requirement: Alert Editor Unsaved State Reflects A Real Difference
The focused editor SHALL show a draft as Unsaved only when its content or its priority groups differ from the saved alert. A save that completes with the draft unchanged since it was submitted SHALL clear undo and redo history. A save that completes after the draft was edited SHALL move only the saved baseline and SHALL keep undo and redo history.

#### Scenario: Edit is put back by hand
- **WHEN** the user changes a value and then enters the saved value again
- **THEN** the editor shows Saved, Save and Revert are unavailable, and leaving does not ask about unsaved changes
- **AND** Undo is still available and returns the changed value as Unsaved

#### Scenario: Normal save
- **WHEN** a save completes and the draft was not edited while it ran
- **THEN** the editor shows Saved and Undo and Redo are unavailable

#### Scenario: Draft edited during a save
- **WHEN** a save completes and the draft was edited while it ran
- **THEN** the editor shows Unsaved with the later edit
- **AND** Undo returns to the draft that was submitted, and further Undo returns the steps from before the save
- **AND** the submitted draft shows Saved when the server stored it unchanged, and Unsaved when the server filled in a value such as the active TTS provider

#### Scenario: Draft edited during a save and put back
- **WHEN** a save completes and the draft was edited while it ran but again matches what was submitted
- **THEN** the editor shows Saved with the server's answer and Undo and Redo are unavailable

