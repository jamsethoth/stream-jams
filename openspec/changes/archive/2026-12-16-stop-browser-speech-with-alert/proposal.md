## Why

Skipping or stopping an alert leaves its browser speech talking (BL-116). Reproduced on 2026-12-16 on the dev instance in Chrome 159: `speechSynthesis.speaking` was still true 2.7 seconds after a skip, and also after the Alerts module was turned off. Speech also went on after the overlay lost its connection, and mute didn't stop speech whose alert had already ended.

## What Changes

The maintainer set these rules on 2026-12-16:

- An alert that is skipped or stopped stops its speech at once.
- An alert that ends normally lets its speech finish.
- Mute cancels browser speech, including speech whose alert has already ended.
- A browser source that loses its connection stops its speech when it goes transparent.

Stopping one alert doesn't silence another alert's speech.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `alert-playback-operator-controls`: adds when browser speech stops and when it finishes.

## Impact

- `apps/web/src/overlay`: a small speech queue, used by the overlay controller and `OverlaySurface`.
- No change to the server, API shapes, saved data or dependencies. The desktop overlay never receives speech, and the Alert editor preview has its own cancel.
