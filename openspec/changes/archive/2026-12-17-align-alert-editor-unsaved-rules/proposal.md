## Why

The Alert editor and the Screen Effects editor follow different rules for "Unsaved" and for undo after a save. The maintainer approved one set of rules for both on 2026-12-16 (backlog BL-118). Screen Effects already follows them.

- In the Alert editor any edit showed Unsaved, even one typed back by hand. Save then sent a request that changed nothing, and leaving asked about changes that did not exist.
- An edit made while a save was running cut undo history back to the saved version, so the steps before the save were lost.

## What Changes

- "Unsaved" means the draft's content differs from the saved alert, or its priority groups do. An edit put back by hand shows Saved: Save and Revert are disabled and leaving does not ask. Undo and Redo still work.
- When the draft was edited during a save, the save moves only the saved baseline. Undo and redo history is kept.
- A normal save still clears undo history, as before.
- The draft is compared with what was submitted, not with the server's answer, because a save can fill in values such as the active TTS provider. A draft edited during the save and put back to what was submitted counts as saved.

## Left Alone

- The Screen Effects editor (BL-119) and sharing one history implementation (BL-120).
- The signatures in `editor-state.ts`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `alert-configuration-management`: one added requirement for the Unsaved and undo rules.

## Impact

- `apps/web/src/management/alerts/editor/editor-state.ts` (`isEditorDirty`), `alert-editor-rules.ts` (`completeAlertEditorSave`) and their tests.
- `docs/backlog.md`: BL-118 removed.
- No server, dependency or bundle budget change.
