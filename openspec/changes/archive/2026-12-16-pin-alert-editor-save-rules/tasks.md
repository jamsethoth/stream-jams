# Tasks

## 1. Pin current behaviour

- [x] 1.1 Add rendered save-flow tests: cancelled review, cancelled review while leaving, second Save, Save and leave during a save, failed live check, failed save and retry, leaving a set that isn't live, and a server-required review while leaving.
- [x] 1.2 Run them against the page from `origin/main` and confirm they pass.

## 2. Move the rules

- [x] 2.1 Move the pure rules to `alert-editor-rules.ts` and import them in the page.
- [x] 2.2 Move their eight tests to `alert-editor-rules.test.ts` without changing an assertion, with shared documents in `alert-editor-fixtures.ts`.
- [x] 2.3 Remove the page's test-only exports.
- [x] 2.4 Add backlog rows for the problems found and the follow-ups.

## 3. Verification

- [x] 3.1 Lint, typecheck, unit tests, build with the bundle check, Storybook gates and the Playwright alert editor specs.
- [x] 3.2 Live check on a dev instance with a throwaway home.
