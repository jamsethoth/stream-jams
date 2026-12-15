## Why

`AGENTS.md` says overlay composition stays outside React. For browser sources it lives in one effect, six refs and several state values in `apps/web/src/overlay/OverlayApp.tsx`, so testing a composition rule means mocking the client module and rendering React.

The maintainer approved starting architecture candidate 11 on 2026-12-15 and answered its design questions the same day. This is a refactor: the overlay's output and its reports to the server don't change.

## What Changes

- A plain `OverlayController` (`apps/web/src/overlay/overlay-controller.ts`) owns one browser source's connection, early-change queue, dedupe, prepared instructions, composition, mute state, video mirror handle and playback reports. It publishes a snapshot, or null when the overlay must be transparent.
- `OverlayApp` subscribes with `useSyncExternalStore` and renders. It keeps reading the URL, building asset URLs and registering the offline fallback.
- Composition rules are tested on the controller. A few rendered tests keep covering the wiring.
- The rules that were only in code are now written in the `overlay-browser-resilience` spec.

## Behaviour Found And Left Alone

Each has a backlog row. None is changed here.

- **BL-114:** turning the Alerts module off doesn't stop the current alert or clear its queue. The overlay blanks without a report, the queue waits for the watchdog, and the server then starts the next alert. The maintainer chose a separate server fix.
- **BL-115:** more than 100 changes before the first composition leave the source transparent until it's reloaded.
- **BL-116:** browser speech isn't cancelled when its alert is skipped or stopped.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `overlay-browser-resilience`: adds requirements for the composition rules the browser source already follows.

## Impact

- `apps/web/src/overlay/OverlayApp.tsx`, the new controller and their tests.
- No change to `overlay-client.ts`, `OverlaySurface`, the desktop overlay, the server or any dependency.
