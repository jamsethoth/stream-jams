# Proposal: One Status Polling Module For Management And Operator Pages

## Why

Sixteen management and operator loops poll runtime status, and each page wrote its own loop. The loops disagree on whether they pause in a hidden tab, refresh when the tab returns, back off after errors, and label retained state as stale. So the same outage looks and behaves differently from page to page. `docs/ui-guidelines.md` "Status Freshness" asks for one behaviour. Each page must update at least every five seconds while visible. When a refresh fails, the page keeps the last known state, labels it stale, and shows an actionable error.

This is candidate 10 of the architecture review of 2026-12-14 (`C:\StreamJamsDev\briefs\architecture-review-2026-12-14-stream-jams.html`, card `c10`).

## The loops on origin/main 7f618c56

| Loop | Interval | Pauses when hidden | Skips while in flight | Discards stale responses | Backs off after errors | Shown on error |
| --- | --- | --- | --- | --- | --- | --- |
| `audio/use-audio-status` (Audio outputs, Alert editor) | 4 s | yes, refreshes on return | yes | yes | no | last value + stale banner |
| Alert sets browser sources | 5 s | no | yes | on unmount only | no | last value + "Connection status stale" + banner |
| Home setup readiness (only while the event source starts) | 5 s | no | yes | on unmount only | no | last value + banner, no stale flag |
| Music desktop placement | 5 s | yes, no refresh on return | yes | on unmount only | no | last value + stale text + banner |
| Music sources status | 4 s | yes, no refresh on return | yes | yes | no | "status stale" + banner |
| Music layout preview | 1 s | yes | yes | on unmount only | no | sample track |
| Providers event-source list | 5 s | no | yes | on unmount only | no | last value + banner, no stale flag |
| Automation permissions | 5 s | yes, refreshes on return | yes | yes | no | last value + stale text + banner |
| Overlay surfaces | 5 s | yes, refreshes on return | yes, and while saving | yes | no | last value + stale text + banner |
| Timers states and sources | 5 s | yes, no refresh on return | yes | yes | no | last value + stale banner |
| Video queue | 1.5 s | yes, refreshes on return | yes, and during a command | yes | doubling to 15 s | last value + banner |
| Operator playback and timers | 2 s | yes, refreshes on return | yes, and during a command | yes | doubling to 15 s | last value + stale banners |

Data overlays (#182) merged while this change was in review and added four more loops, converted here too:

| Loop | Interval | Pauses when hidden | Skips while in flight | Discards stale responses | Backs off after errors | Shown on error |
| --- | --- | --- | --- | --- | --- | --- |
| Data definitions | 5 s | yes, refreshes on return | yes, and during a command | by revision | no | last value + stale text |
| Twitch data sources | 5 s | yes, no refresh on return | yes, and during a command | yes | no | last value + stale text |
| Data template picker source status | 5 s | no | yes | on unmount only | no | "status unavailable" and apply blocked |
| Operator Data | 2 s | yes, no refresh on return | yes, and during a command | yes | no | last value + stale text |

Not counted as status polling, and unchanged:

- Clock ticks: Video queue at 500 ms, the Operator timer at 250 ms, and the overlay `TimerStack` and `MusicWidget`.
- Toast expiry, the alert-editor focus deferral, the alert preview controller, and the asset and screen-effect preview timeouts.
- The overlay and desktop-overlay timers and the media volume envelope.
- Workflow polls that end on their own: Pear pairing and Twitch device authorization.
- The 60-second media-preview lease renewal.

## Decision

On 2026-12-14 the maintainer chose:

- **Shared behaviour:** every status loop pauses while the tab is hidden and refreshes at once on return. It skips a tick while a request is in flight and discards responses from an older request. On error it keeps the last value, flags it stale and shows the error. Home and Providers gain a stale label.
- **Backoff:** every loop doubles its delay after each consecutive failure, up to 15 seconds, and returns to its interval after the first success.
- **Intervals:** stay per page.

## What Changes

- `foundation/status-poll.ts` (`startStatusPoll`) owns timing, visibility, the in-flight skip, latest-request-wins, backoff and cleanup, outside React, so its tests use fake timers without rendering pages.
- `foundation/use-status-poll.ts` (`useStatusPoll`) is grown from the shape of `useAudioStatus` (`value`, `loading`, `error`, `refresh`) and adds:
  - `stale`;
  - `invalidate`, which discards an in-flight response while a page command runs;
  - `markFresh`, used after a page applied a fresh server response itself;
  - `onValue`, for pages that merge polled status into their own state;
  - `canPoll`, which holds ticks and the tab-return refresh while a page command is in flight;
  - `needsPolling`, which skips ticks while status is settled (Home) but still refreshes when the tab returns.
- Pages say "poll this, every N seconds" and render value, stale flag and error. `useAudioStatus` becomes a thin wrapper.
- The error is built once per outage. Later consecutive failures keep the first error and its reference, as Alert sets already did, so an outage writes one console line instead of one per failed request.
- An explicit refresh never waits behind an in-flight request: the older response is discarded. Before, `useAudioStatus` waited for it, and Automation did not.
- Operator polls playback and timers as two loops with the same interval, so a timer outage backs off on its own.

### Visible changes

- Alert sets, Providers and Home stop polling while the tab is hidden and refresh at once when it returns.
- Music desktop placement, Music sources, Timers, Twitch data sources and Operator Data refresh at once when the tab returns.
- The Data template picker stops checking Twitch source status while the tab is hidden and checks at once when it returns.
- A successful command on Data definitions or Operator Data clears the stale message, because its response is current. A failed one no longer hides it.
- Home and Providers show "Showing the last known … ; it may be stale." with their refresh error.
- During an outage every page retries after 1, 2, 4 … intervals up to 15 s, so recovery can take up to 15 s to show.
- A refresh failure on the Video queue reads "The video queue could not be refreshed" once a queue is shown. Before, it read "could not be loaded".
- The Timers stale banner says refresh "retries automatically" instead of "every five seconds".
- The Operator "Retry loading playback state" button keeps the error visible until the retry succeeds, instead of showing "Loading" first.

## Out Of Scope

- The excluded timers above.
- Push-based status (WebSocket) for management pages.
