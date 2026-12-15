# Tasks

## 1. Server

- [x] 1.1 Add `EventIntakeTracker` (record an outcome, reset on connect and disconnect, ignore an outcome from an earlier connection, report warnings) and use it in the Twitch and Streamer.bot event sources in place of their copies.
- [x] 1.2 Add `EventSourceIntake` and pass one instance, with the maintenance gate inside, to both sources. Twitch's `handleNotification` checks for an active registration and enters the gate itself; composition's EventSub notification handler only forwards to it.
- [x] 1.3 Add `EventSourceStatus.reason`; Twitch sets `authorization-update-required` for missing scopes and drops it when the diagnostics fallback replaces the message; `toEventSourceRuntimeError` reads the reason instead of the message.
- [x] 1.4 Re-export core's `EventSourceWarnings` from the server's `event-source.ts`; composition passes warnings through.

## 2. Tests

- [x] 2.1 Contract: a rejected event is a warning, not live status, and the count starts again on disconnect and on connect; a rejection from a stale connection is ignored (fails for both sources with the tracker's connection check removed); the authorization-update reason is set and dropped on disconnect (Twitch).
- [x] 2.2 `toEventSourceRuntimeError`: the reason selects the reconnect next step; the message alone does not.
- [x] 2.3 Existing source, coordinator, runtime and e2e tests pass unchanged apart from building the fakes through the new intake input.

## 3. Verification

- [x] 3.1 `corepack pnpm lint`, `corepack pnpm typecheck`, `corepack pnpm build` and `corepack pnpm test`. Under parallel-session load the full Vitest run had 15 timeouts in 7 web files this change does not touch; all 7 passed when rerun alone (`TimerStackEditor.test.tsx` needed a second solo run). The `node --test` script checks pass (146 of 147, none failing).
- [x] 3.2 Live check on the dev instance (39287) with a throwaway home, through the dev Streamer.bot 1.0.7 relay: a broken Raid frame is rejected, the Event sources row shows `Healthy` with a warning marker and "1 event rejected since this source connected" with its reference ID, a later valid Raid leaves the count at 1, and Diagnostics lists no problem while its raw logs carry the rejection under that reference. Twitch was not checked live: no Twitch account is connected in a throwaway home.
