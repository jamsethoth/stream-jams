# Tasks

## 1. Session

- [x] 1.1 Add `AlertEditorSession` with load, draft, save with review, and the shared lock.
- [x] 1.2 Add `useAlertEditorSession` and make the page render its snapshot.
- [x] 1.3 Keep every existing rendered test passing without changing an assertion, except the two messages fix 5 replaces.

## 2. Fixes (BL-124)

- [x] 2.1 One save flow at a time; a second leave request is refused with a reason.
- [x] 2.2 Drop a late save answer for a closed alert.
- [x] 2.3 Drop a late design copy for a closed alert and close its dialog.
- [x] 2.4 Show the reason in the review when the draft became invalid.
- [x] 2.5 State the real reason when a leave is refused.
- [x] 2.6 Keep the review's profiles and outputs until it closes.
- [x] 2.7 Remove BL-124 from the backlog.

## 3. Verification

- [x] 3.1 Lint, typecheck, unit tests, build with the bundle check, Storybook gates and the Playwright alert editor specs.
- [x] 3.2 Live check on a dev instance with a throwaway home.
