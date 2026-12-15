## Context

Two overlays render the same `OverlaySurface`. The desktop overlay already has a plain controller that publishes a snapshot; the browser source didn't.

| | Browser source | Desktop overlay |
| --- | --- | --- |
| Transport | WebSocket that reconnects; messages need no reply | Private link to the desktop app; every request gets a reply |
| Content | One module per source, sent as a whole composition | Many layers built from separate pieces |
| Trust | Checks that each instruction matches its URL | Re-checks every request and ignores old sessions |
| Media | URLs built from the route; `OverlaySurface` does the timing | Loads and releases media files and runs its own timers |

## Goals / Non-Goals

**Goals:** composition rules testable without React or a module mock; identical output, ordering, dedupe and reports.

**Non-Goals:** changing `overlay-client.ts`, the desktop overlay or any behaviour listed in the proposal as left alone.

## Decisions

The maintainer decided the first two on 2026-12-15.

1. **Same shape as the desktop controller, no shared code.** The only duplication is a two-line recent-ID set (1,000 here, 64 there) and the publish pattern. Sharing it would tie two different overlays together. One controller for both would need a switch for nearly every row above.
2. **The controller owns the connection.** The early-change overflow must close the connection, and reports and the mirror handle come from it, so one owner keeps those rules in one place. Asset URLs stay in React: they are pure functions of the route and have no state.
3. **`connect()` returns its own close function**, and `OverlayApp` calls it from one effect. A controller can connect again after closing, which is what StrictMode's remount does. Connecting on the first subscriber was considered, but then subscribing would open a socket as a side effect.
4. **The snapshot is null when the overlay must be transparent.** The fail-closed rule then sits in the controller, and React has one branch.
5. **The client is a constructor argument** that defaults to `connectOverlayClient`, so tests pass a fake.

## Risks / Trade-offs

- [`useSyncExternalStore` renders synchronously, where `useState` updates were scheduled] → A message renders slightly earlier, never later. Playback timing uses epoch times from the server, so start and end don't move.
- [The overlay bundle has 1.32 KiB of room] → Code moves rather than grows, and the bundle check runs in the build.

## Migration Plan

None. Reverting the commit restores the old page.
