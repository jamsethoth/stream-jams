## Why

Turning the Alerts module off doesn't stop alerts (BL-114). The browser source goes blank without reporting, so the queue waits for the watchdog: about 10 seconds for a 5-second alert. The server then starts the next queued alert, and the browser source shows it although the module is off.

Found and reproduced on 2026-12-15 during architecture candidate 11. The maintainer chose a separate server fix that follows Screen Effects.

## What Changes

- Saving the Alerts module as disabled stops the current alert on every output, records it as skipped and clears the waiting alerts.
- An event that was already being prepared when the module was disabled is not queued.
- A recent alert can't be replayed while the module is disabled. The replay command fails with the existing "no longer available" conflict, as it does for Screen Effects.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `alert-playback-operator-controls`: adds what happens to alert playback when the module is disabled.

## Impact

- `PlaybackCoordinator` and the module configuration wiring in `runtime-composition.ts`.
- No change to the web app, API shapes, saved data or dependencies.
