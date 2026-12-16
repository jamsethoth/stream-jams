## Context

`speechSynthesis` has one queue per page, and `cancel()` empties all of it. `OverlaySurface` only sees an instruction disappear, so it can't tell a stop from a normal end. The server sends `overlay.playback.stop` only for a skip, a timeout, a failed delivery or shutdown, never for a normal end.

## Decisions

- **The controller stops speech when the stop message arrives.** It's the one place that knows the reason. Matching by instruction ID also covers an alert that is skipped while its device audio plays on after its picture ended.
- **The overlay keeps its own queue and gives the browser one utterance at a time.** `cancel()` then only ever drops the speech being stopped, and the next one starts. A waiting utterance can be removed without touching the one being spoken.
- **Mute moves from each instruction to the surface.** It then also reaches speech whose alert has ended.
- **Speech starts in a layout effect.** With a passive effect, a stop could arrive after the alert was shown but before its speech started, and the speech would then never be stopped.

## Risks

- The next speech waits for the browser's `end` or `error` event. If a browser's engine hangs without sending either, later speech waits too, as it would in the browser's own queue.
- A short connection drop cuts speech off, and it isn't replayed.
- Speech already handed to Speaker.bot still can't be recalled.
