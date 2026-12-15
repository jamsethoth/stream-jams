# Tasks

## 1. Builder

- [x] 1.1 Record each local copy's reference source, next-step handling, Diagnostics link and fallback cause, and ask the maintainer for the rule.
- [x] 1.2 Type the shared builder's `referenceId` as always a string.
- [x] 1.3 Replace the builder test with one table test: server reference, missing reference, blank server fields, non-Error cause, deliberate null cause, Diagnostics link.

## 2. Pages

- [x] 2.1 Delete the eleven local copies and call the shared builder from each page.
- [x] 2.2 Let the Alert editor post both `ui-` and `ui_` browser references to Diagnostics.
- [x] 2.3 Leave `VideoQueuePanel` `queueError` and the purpose-built builders unchanged.

## 3. Tests

- [x] 3.1 Alert editor tests expect `ui-` generated references.
- [x] 3.2 Alert Sets, Settings and Alert editor fixtures that modelled server failures as plain `Error` throw `ManagementHttpError` with the reference, as the real client does.
- [x] 3.3 Stories that show an expected action error filter only that error's console line through `allowActionErrorLogs`; Desktop stories stub the overlay surfaces API.
- [x] 3.4 Live Playwright specs allow only the expected `[reference] summary` console lines of the failures they trigger.

## 4. Verification

- [x] 4.1 Lint with the error-provenance check, typecheck, web Vitest suite and Storybook gates.
- [x] 4.2 Live check on the dev instance: trigger one error on a changed page and confirm the text and the Diagnostics link.
