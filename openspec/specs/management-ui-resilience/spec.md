# management-ui-resilience Specification

## Purpose
Define reliable management loading, navigation, status, error, and feedback behavior across supported layouts.
## Requirements
### Requirement: Internal Management Navigation Preserves Dirty-State Protection
The management UI SHALL route same-origin internal management links through the existing dirty-navigation confirmation flow while preserving native external, modified-click, download, and new-window behavior.

#### Scenario: Correction link is followed with unsaved changes
- **WHEN** a user activates a `/manage` correction or usage link while domain changes are dirty
- **THEN** the system presents the same Save and leave, Discard, and Cancel choices used by primary navigation
- **AND** navigation occurs only after that flow allows it

### Requirement: Initial Load Failures Are Not Presented As Valid State
The management UI SHALL distinguish initial load failure from valid empty, default, or editable state.

#### Scenario: Settings fail to load
- **WHEN** the initial settings request fails
- **THEN** the page shows an actionable retry-only failure surface
- **AND** it does not expose editable fallback settings or mutation actions

#### Scenario: Inventory fails to load
- **WHEN** Alerts or Assets initial inventory loading fails
- **THEN** the page does not also show a valid empty-state message or creation action

### Requirement: User-Facing Errors Are Operator Safe
The management UI SHALL show a concise human-readable cause and next step without exposing raw schema issue arrays, stack traces, or internal exception serialization.

#### Scenario: Structured validation fails
- **WHEN** a management operation returns structured validation issues
- **THEN** the error surface summarizes the affected field or expected value in plain language
- **AND** raw structured detail remains available only through Diagnostics or logs

### Requirement: Primary Workflows Remain Reachable At Supported Widths
The management UI SHALL keep every primary destination, current status, and primary row action reachable without requiring horizontal scrolling at desktop, tablet, and readable mobile widths.

#### Scenario: Navigation is shown on a narrow mobile viewport
- **WHEN** the management UI is rendered at 390 CSS pixels wide
- **THEN** all primary destinations remain visibly discoverable through the navigation control

#### Scenario: Dense inventory is shown on a narrow viewport
- **WHEN** a provider, alert, asset, or readiness inventory no longer fits its desktop columns
- **THEN** identity, status, and primary action remain visible
- **AND** secondary comparison data may move to the selected detail surface

### Requirement: Composite Controls Implement Their Declared Keyboard Model
The management UI SHALL use native control semantics or implement the complete keyboard behavior required by declared tab and selection roles.

#### Scenario: Inspector tabs are keyboard operated
- **WHEN** focus is within a tab list
- **THEN** Arrow keys, Home, and End move the active tab using one roving tab stop
- **AND** each tab identifies its controlled tab panel

#### Scenario: Asset and canvas selections are keyboard operated
- **WHEN** a keyboard user activates an asset choice or canvas layer with Enter or Space
- **THEN** the corresponding item becomes selected and exposes that state programmatically

### Requirement: Shared Presentation Uses Locale-Aware Formatting
The management UI SHALL derive document language and direction at runtime and SHALL format dates, numbers, byte units, durations, and plurals through shared `Intl`-based helpers.

#### Scenario: Singular values are rendered
- **WHEN** a duration or usage count equals one
- **THEN** the UI renders a singular unit such as `1 hour`, `1 day`, or `1 use`

#### Scenario: Right-to-left or user-generated text is rendered
- **WHEN** the browser locale is right-to-left or overlay text determines its own direction
- **THEN** the document or text boundary exposes the corresponding direction without changing stored content

### Requirement: Status Summaries Exclude Zero-Value Problem Noise
The management UI SHALL omit zero-value blocker and warning facts and SHALL replace zero-only impact counts with a concise outcome.

#### Scenario: Active alert set has no validation issues
- **WHEN** the Home summary contains zero blockers and zero warnings
- **THEN** neither problem fact is rendered

#### Scenario: Provider activation affects no active alerts
- **WHEN** activation impact contains zero matching and zero unmatched alerts
- **THEN** the UI states that no active alerts are affected instead of rendering both zero counts

#### Scenario: Provider activation has a mixed impact
- **WHEN** either matching or unmatched alert count is zero
- **THEN** the zero-valued count is omitted while the nonzero impact remains visible

### Requirement: Diagnostics Refresh Preserves The Active View
The management UI SHALL refresh Diagnostics evidence without resetting the user's current tab, search, filter, or sort state.

#### Scenario: Filtered Diagnostics view is refreshed
- **WHEN** a user refreshes Diagnostics after selecting a tab and filter
- **THEN** the latest evidence loads into that active tab
- **AND** the current search, filter, and sort selections remain unchanged

### Requirement: Alert Editor Action Failures Do Not Reflow The Workspace
The management UI SHALL present post-load alert-editor action failures without changing the authoring workspace dimensions and SHALL retain diagnostic evidence after transient feedback disappears.

#### Scenario: Alert editor action fails
- **WHEN** a save, preview, test, or editor command fails after the editor has loaded
- **THEN** the actionable error appears in a fixed bottom-right surface with a dismiss control
- **AND** it automatically disappears after eight seconds
- **AND** its reference ID can locate the sanitized failure in Diagnostics

#### Scenario: Alert editor fails to load
- **WHEN** the initial alert document or set cannot be loaded
- **THEN** the blocking failure remains inline and persistent with a route back to Alerts

### Requirement: Transient Management Feedback Uses One Non-Reflowing Toast Pattern
The management UI SHALL present transient action success, failure, warning, and state feedback through one shared toast pattern without changing page or editor layout.

#### Scenario: Management action succeeds or changes transient state
- **WHEN** a user completes an action that currently reports saved, copied, queued, tested, exported, restored, opened, enabled, disabled, created, duplicated, deleted, replaced, reverted, or preview state
- **THEN** the result appears in a fixed viewport toast instead of inline page flow
- **AND** success uses the positive green tone
- **AND** a completed action requiring review or corrective follow-up uses the warning yellow tone
- **AND** success or warning feedback automatically disappears after four seconds

#### Scenario: Management action fails after usable content has loaded
- **WHEN** a save, copy, test, export, mutation, or other nonblocking command fails
- **THEN** the actionable failure appears in the same fixed viewport toast region
- **AND** it uses the negative red tone
- **AND** it can be dismissed immediately and automatically disappears after eight seconds
- **AND** available timestamp, reference ID, correction, and Diagnostics actions remain entirely inside the toast at supported widths

#### Scenario: Toast tone communicates meaning accessibly
- **WHEN** a success, warning, or failure toast is shown
- **THEN** its text identifies the outcome in addition to the green, yellow, or red tone
- **AND** assistive technology receives a polite status for success or warning and an alert for failure

#### Scenario: Feedback requires correction or represents blocked page state
- **WHEN** a failure blocks initial loading, marks runtime data stale, belongs to a field or wizard, or requires a confirmation decision
- **THEN** the message remains inline with the affected content until the state is resolved

#### Scenario: Toast content exceeds its preferred width
- **WHEN** a timestamp, reference ID, translated string, or action label is wider than the available toast content area
- **THEN** the content wraps within the toast
- **AND** the toast remains inset within the viewport without horizontal overflow

### Requirement: Unexpected Management Client Failures Produce Safe References
The management application SHALL record unexpected bootstrap, React render, window error and unhandled rejection failures through an authenticated bounded diagnostic route. The first owning browser boundary SHALL assign one reference which the recovery surface and Raw logs reuse. The visible recovery surface SHALL provide safe copy and that stable reference without exposing a stack or serialized exception.

#### Scenario: React rendering fails
- **WHEN** a management component throws during rendering or a supported lifecycle
- **THEN** the root error boundary shows an actionable recovery surface with a Diagnostics reference
- **AND** Raw logs retain the redacted structured exception

#### Scenario: Failure occurs outside React
- **WHEN** management receives a window error or unhandled promise rejection
- **THEN** the global boundary submits one authenticated diagnostic report with the same locally assigned reference

#### Scenario: Diagnostic reporting also fails
- **WHEN** the management diagnostic request cannot be delivered
- **THEN** the client writes one console fallback and does not recursively retry or replace the original failure
- **AND** the recovery surface retains the original reference

#### Scenario: Client report lacks management authorization
- **WHEN** an unauthenticated or CSRF-invalid request submits a client exception
- **THEN** the server rejects it without creating a runtime diagnostic record

### Requirement: Management Action Errors Follow One Rule
Management pages SHALL build an action error from a failed request through the one shared builder. The error SHALL carry the server's reference ID when the failure has one, else a generated browser reference. It SHALL show the server's next step when the failure has one, else the page's own next step. It SHALL link to Diagnostics for its reference. When the thrown value is not an `Error`, the cause SHALL read "The request failed for an unknown reason." When a page passes no cause on purpose, for a local condition, the error SHALL show no cause line. Purpose-built errors for a single page condition MAY keep their own builder.

#### Scenario: Server failure with reference and next step
- **WHEN** a management request fails with a server reference ID and next step
- **THEN** the page shows that reference, that next step and an `Open Diagnostics` link to `/manage/diagnostics?reference=<reference>`

#### Scenario: Failure without a server reference
- **WHEN** a management request fails without a server reference ID or next step
- **THEN** the page shows a generated `ui-` reference, its own next step and an `Open Diagnostics` link for that reference

#### Scenario: Thrown value is not an Error
- **WHEN** a management action rejects with a value that is not an `Error`
- **THEN** the cause reads "The request failed for an unknown reason."

### Requirement: Runtime Status Polling Follows One Rule
Management and Operator pages that poll runtime status SHALL poll through one shared polling module at the page's own interval. A loop SHALL NOT poll while the document is hidden, and SHALL refresh at once when the document becomes visible again. A loop SHALL NOT start a scheduled request while an earlier request is in flight, and SHALL apply only the response of its latest request. After consecutive failures a loop SHALL double its delay up to 15 seconds, and SHALL return to its interval after a success. When a refresh fails, the page SHALL keep the last known status, label it stale, and show one actionable error for the outage; a preview that only illustrates live data MAY fall back to its sample instead. A loop SHALL stop when its page unmounts.

#### Scenario: Hidden tab pauses polling
- **WHEN** the management tab is hidden
- **THEN** no status request is sent until the tab is visible again
- **AND** the page refreshes its status as soon as the tab becomes visible

#### Scenario: Slow response does not overlap
- **WHEN** a status request is still in flight at the next interval
- **THEN** no second request starts
- **AND** the next request is scheduled one interval after the slow response settles

#### Scenario: Outage backs off and is labelled stale
- **WHEN** the local service stops responding while a status page is open
- **THEN** the page keeps the last known status with a stale label and one actionable error
- **AND** retries wait 1, 2 and 4 intervals, and then no more than 15 seconds
- **AND** the first successful response clears the error and restores the page's interval

#### Scenario: Page command applies newer state
- **WHEN** a page command returns fresh status while a poll is in flight
- **THEN** the older poll response is discarded
- **AND** the refresh error clears and backoff ends

