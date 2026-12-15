# Tasks

## 1. Decision

- [x] 1.1 Record each polling loop's interval, hidden-tab, in-flight, stale-response, backoff and error behaviour, list the excluded timers, and ask the maintainer for the shared rule.

## 2. Module

- [x] 2.1 Add `startStatusPoll` in `foundation/status-poll.ts`: interval, hidden pause and resume, in-flight skip, latest-request-wins, doubling backoff to 15 s, `refresh`, `invalidate`, `markFresh` and `stop`.
- [x] 2.2 Add `useStatusPoll` in `foundation/use-status-poll.ts` from the `useAudioStatus` shape, with `stale`, `onValue`, `canPoll` and one error per outage.
- [x] 2.3 One focused suite for each: interval, non-immediate start, hidden pause and resume, in-flight skip, `canPoll`, invalidate, non-blocking refresh, backoff and reset, stop and timer cleanup, stale flag, first-load error, `markFresh`, null loader and unmount.

## 3. Pages

- [x] 3.1 Convert `useAudioStatus`, Alert sets, Home, Music desktop placement, Music sources, the Music layout preview, Providers, Automation, Overlay surfaces, Timers, Video queue and Operator.
- [x] 3.2 Home and Providers show a stale label with their refresh error.
- [x] 3.3 Move the generic hidden-tab and unmount tests from Automation and Overlay surfaces into the module suite; page tests keep their page-specific assertions.
- [x] 3.4 Update the audio hook test that asserted an explicit refresh waited for an in-flight poll.

## 4. Stories And Docs

- [x] 4.1 Storybook stories for the Home and Providers stale state.
- [x] 4.2 Point "Status Freshness" in `docs/ui-guidelines.md` at the shared module.

## 5. Verification

- [x] 5.1 Lint, typecheck, web Vitest suite and Storybook gates.
- [x] 5.2 Playwright specs for the affected pages.
- [x] 5.3 Live check on the dev instance: a status page refreshes, pauses while hidden, and shows the agreed behaviour when the server stops.
- [x] 5.4 Raise the Operator bundle budget from 183.5 to 184.5 KiB gzip (main 183.35, this change 183.73; maintainer approved).

## 6. After Merging Data Overlays (#182)

- [x] 6.1 Merge main and convert Data definitions, Twitch data sources, the template picker and Operator Data.
- [x] 6.2 Hold the tab-return refresh during a page command; split Home's settled check into `needsPolling`.
- [x] 6.3 Rerun lint, typecheck, the web Vitest suite, Storybook gates and Playwright on the merged branch.
- [x] 6.4 Raise the Operator bundle budget from main's 189.25 to 192 KiB gzip (main 188.99, this change 189.34; maintainer approved). This replaces 5.4.
