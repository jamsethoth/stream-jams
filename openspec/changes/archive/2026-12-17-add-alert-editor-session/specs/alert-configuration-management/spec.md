## MODIFIED Requirements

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
- **AND** confirming sends the same draft with live impact confirmed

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

## ADDED Requirements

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
