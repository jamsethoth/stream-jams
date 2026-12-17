## ADDED Requirements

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
