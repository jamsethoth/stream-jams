## ADDED Requirements

### Requirement: Screen Effect Editor Saves Run One At A Time Through A Live Review
The Screen Effects editor SHALL run at most one save at a time. A save that needs live-impact confirmation SHALL open the live review whether it was requested by Save or by Save and leave, and a Save and leave SHALL leave only after the save succeeds. A Save and leave that is refused SHALL state the reason. An answer to a save that arrives after another effect was opened SHALL NOT change the open effect.

#### Scenario: Leaving a live effect
- **WHEN** the user chooses Save and leave for an enabled effect in the active set
- **THEN** the live review opens and no save request is sent
- **AND** confirming it saves with live impact confirmed and then changes the route

#### Scenario: Review is cancelled while leaving
- **WHEN** the user chose Save and leave and then cancels the live review
- **THEN** no save request is sent, the route does not change and the draft is kept
- **AND** the unsaved-changes guard says that the review was cancelled

#### Scenario: Reviewed save fails while leaving
- **WHEN** the save confirmed from a leaving review fails
- **THEN** the review closes, the route does not change, and the unsaved-changes guard shows the failure once

#### Scenario: Save and leave while a save is running
- **WHEN** Save and leave is chosen while a save request is pending or the live review is open
- **THEN** no second save request is sent and the guard says that another save is in progress

#### Scenario: Server requires a review
- **WHEN** a save without confirmation is refused because the effect's set went live after the editor opened
- **THEN** the live review opens with no error shown
- **AND** confirming it sends the same draft with live impact confirmed

#### Scenario: Save answers after another effect was opened
- **WHEN** a save request answers after the user discarded and opened another effect
- **THEN** the open effect shows its own content as saved and no save message appears
