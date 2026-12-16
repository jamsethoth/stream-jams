## Why

`AlertEditorPage.tsx` is 2,108 lines. The rules for what a save sends and what it can change live sit at the bottom of the page file, and four of them were exported only so the page test could reach them. The save flow itself (review, leaving, failure, a second save) lives in React closures and had gaps in its tests.

The maintainer approved architecture candidate 9 on 2026-12-16 and chose to deliver it in steps. This is the first step. It changes nothing a user can see.

## What Changes

- The pure rules move to `alert-editor-rules.ts`: priority assignments, merging a save's answer into the draft, sample evaluation, live impact and affected profiles. Their eight tests move to `alert-editor-rules.test.ts` unchanged.
- The page's four test-only exports are gone.
- Eight new rendered tests pin today's save flow, so the next step can move it without changing it by accident. They pass on the page as it was before this change.
- The save flow that was only in code is now written in the `alert-configuration-management` spec.
- The test documents both test files need move to `alert-editor-fixtures.ts`.

## Decided For The Next Steps

The maintainer decided these on 2026-12-16. None is implemented here.

1. A non-React session will own loading, the draft and history, saving with review, and the rules. The page keeps selection, tabs, canvas view, pickers, samples, preview and test sends.
2. Saving with review becomes one explicit state: idle, checking, reviewing, saving.
3. Both editors follow six rules: "Unsaved" means a real difference; a normal save clears undo history and an edit made during a save keeps it; one save runs at a time and a late answer never reaches another item; Save and leave runs the same review as Save; a server request for review opens the review without an error; messages when leaving state the real reason.
4. Screen Effects keeps its own code. Sharing history is BL-120.

## Behaviour Found And Left Alone

Each has a backlog row. The pinned tests record two of them as they are today: the "Resolve the validation errors" message after a cancelled review while leaving, and after Save and leave during a running save (both BL-124, item 5).

- **BL-124:** six Alert editor save problems, to be fixed with the session.
- **BL-118, BL-119, BL-121, BL-122, BL-123:** follow-ups for both editors.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `alert-configuration-management`: adds a requirement for the save flow the editor already follows.

## Impact

- `apps/web/src/management/alerts/editor/`: the page, its test, and three new files.
- `docs/backlog.md`.
- No change to the server, `editor-state.ts`, Screen Effects or any dependency.
