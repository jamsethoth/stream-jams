## ADDED Requirements

### Requirement: Alert Editor Saves Run One At A Time Through A Live Review
The focused editor SHALL send at most one save request at a time. Before saving a draft that can change live output, it SHALL fetch the alert set's current status and, when the set is active, SHALL ask the user to review the event, profiles and audio outputs affected before sending the save with live impact confirmed. A save requested from the unsaved-changes guard SHALL follow the same review, and the user SHALL leave only after the save succeeds. A save that fails or is not sent SHALL leave the draft, its Unsaved state and the current route unchanged.

#### Scenario: Review is cancelled
- **WHEN** the user cancels the live review
- **THEN** no save request is sent and the draft stays unsaved
- **AND** the next Save opens the review again

#### Scenario: Review is cancelled while leaving
- **WHEN** the user chose Save and leave and then cancels the live review
- **THEN** no save request is sent, the route does not change and the unsaved-changes guard stays open

#### Scenario: Second save while one is running
- **WHEN** Save is activated again, or Save and leave is chosen, while a save request is pending
- **THEN** no second request is sent
- **AND** a pending Save and leave does not change the route

#### Scenario: Live status cannot be checked
- **WHEN** the alert set's status request fails
- **THEN** no save request is sent and the failure names the status check and its next step

#### Scenario: Save fails
- **WHEN** a save request fails
- **THEN** the draft is kept and the next Save sends the same document

#### Scenario: Leaving an alert that is not live
- **WHEN** the user chooses Save and leave and the set is not active
- **THEN** one save is sent without live-impact confirmation and the route changes

#### Scenario: Server requires a review
- **WHEN** a save without confirmation is refused because the server found live impact
- **THEN** the review opens with the server's message and no error
- **AND** confirming sends the same draft with live impact confirmed
