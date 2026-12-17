## Context

Precedents: `alert-preview-controller.ts` with `use-alert-preview.ts`, and `overlay/overlay-controller.ts`. Both are plain objects that publish a snapshot to `useSyncExternalStore`.

## Goals / Non-Goals

**Goals:** save and load rules testable without React; one save flow at a time by construction; a late answer can't reach another alert.

**Non-Goals:** changing `editor-state.ts`, the server, Screen Effects, or the "Unsaved" and undo rules.

## Decisions

The maintainer decided the first three on 2026-12-16.

1. **The session owns everything that decides a save.** Loading, the draft and history, saving with review, reconciling, priority and live-impact rules, and the lock. Selection, tabs, canvas view, pickers, samples, preview and test sends stay in the page because they never change what a save sends.
2. **One explicit save state, no library.** `savePhase` is idle, checking, reviewing or saving. A state-machine library would add a dependency for four states.

   | State | Event | Next |
   | --- | --- | --- |
   | idle | Save, or Save and leave | checking |
   | checking | draft can't change live output, or the set is not active | saving |
   | checking | the set is active | reviewing |
   | checking | the status request fails | idle, with the failure |
   | reviewing | Cancel | idle; a leave is refused with the reason |
   | reviewing | Save changes | saving; or stays, with the reason, if the draft is invalid |
   | saving | the server asks for confirmation | reviewing, with its message |
   | saving | failure | reviewing with the error for a reviewed page save; else idle |
   | saving | success | idle after the set status refresh; a leave then proceeds |

   Any save request outside idle is ignored, or refused with a reason when it comes from the leave dialog.
3. **All six fixes land here**, each with a session test and a rendered test.
4. **`start()` returns its own stop function**, like `OverlayController.connect()`. Each start and stop bumps a run counter, and every awaited answer checks it. That is the whole of fixes 2 and 3, and it makes StrictMode's remount safe.
5. **Messages stay in the page.** The page already owns one error toast and one notice that preview and test sends also use. The session reports through `onError`, `onNotice` and `onSaved`, and holds only the review's own error, which belongs to the review.
6. **The page passes its handlers through a ref.** They depend on the snapshot (the loaded set id for Diagnostics reports), so they can't be constructor arguments without recreating the session.
7. **The review's facts are captured when it opens** (fix 6). The dialog blocks editing, so nothing else could change them.
8. **Draft validity is asked of the page** through `getDraftError`. The condition and style validators live with their inputs, and one of them is a draft the inspector hasn't committed.

## Risks / Trade-offs

- [`useSyncExternalStore` renders synchronously] → Edits already rendered synchronously through `setState` in event handlers; no ordering depends on batching with other state.
- [The page's remaining 1,677 lines are inspectors and dialogs] → Out of scope; splitting them is presentation work.
- [No rendered test was moved out of the 4,400-line page test] → They still pass unchanged, which is the evidence that behaviour held. Trimming the ones the session tests now cover is safer as its own change.

## Migration Plan

None. Reverting the commit restores the page-owned flow.
