## Why

`AGENTS.md` keeps persistence and workflow rules outside React. In the Alert editor they lived in the page: loading, the draft, and a save flow built from two refs, a busy flag and a promise resolver held in state. Overlapping steps could reach states nobody designed, and six such problems were reproduced on 2026-12-16 (backlog BL-124).

This is the second step of architecture candidate 9. The first (#276) moved the pure rules out and pinned the save flow with tests. The maintainer approved the design and all six fixes on 2026-12-16.

## What Changes

- A plain `AlertEditorSession` (`alert-editor-session.ts`) owns one open alert: loading it with its set and TTS providers, the draft and its history, saving with a live review, merging the server's answer into the draft, and the one-operation lock that saving, Test draft and Copy design share.
- The save flow is one explicit state: idle, checking, reviewing, saving.
- `useAlertEditorSession` creates one session per open alert and subscribes with `useSyncExternalStore`. The page renders the snapshot and keeps selection, tabs, canvas view, pickers, samples, preview, test sends and messages.
- Session rules are tested without rendering. The rendered tests stay as wiring and accessibility checks.

### Visible changes (the six fixes, BL-124)

1. Save and leave chosen while a Save's live check is still running is refused with a reason. Before, answers arriving out of order could save the alert and leave the leave dialog locked.
2. A save that answers after another alert was opened is dropped. Before, it marked the new alert Unsaved, and Revert showed the first alert's content.
3. A design copy that answers after another alert was opened is dropped, and its dialog closes with the alert it was for.
4. If the draft became invalid while the live check ran, Save changes shows the reason in the review. Before, it did nothing.
5. Cancelling the review while leaving, or leaving while a save runs, states that reason. Before, both said to resolve validation errors.
6. The review keeps the profiles and audio outputs it opened with until it closes. Before, Profiles showed "None" while the set status refreshed after the save.

Everything else a user sees is unchanged: dialogs, warnings, error wording and focus, undo and redo, the unsaved-changes guard, and what each save sends.

One small timing difference: the success toast from an earlier save now clears when Save is pressed, not when the request is sent.

## Left Alone

- `editor-state.ts` and its interface.
- The Screen Effects editor (BL-119, BL-120).
- "Unsaved" and undo rules (BL-118), and stale-copy detection (BL-121).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `alert-configuration-management`: the save requirement gains the fixed behaviour, and a new requirement places the session outside React.

## Impact

- `apps/web/src/management/alerts/editor/`: the page (1,933 to 1,677 lines), the new session and hook, the rules file and tests.
- `docs/backlog.md`: BL-124 removed.
- No server, dependency or bundle budget change.
