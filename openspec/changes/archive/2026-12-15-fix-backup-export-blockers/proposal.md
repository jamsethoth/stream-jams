## Why

Three ordinary states make backup export fail with a 500, found by the backup prototype for architecture candidate 8 on 2026-12-15. Restore writes a safety backup through the same export first, so it fails too with `SAFETY_BACKUP_FAILED`.

- Twitch and Streamer.bot are both active. Migration 036 allows one active event source per kind, but the backup check still allowed one per capability.
- An image on a Data Overlays canvas was replaced by a GIF, or by audio or video. Asset replacement accepted it, the canvas then hid the element, and the backup check refused the asset.
- Nothing has loaded the alert sets yet on a new install. The starter set is created on first load, and a backup needs one active set. This stopped someone from restoring a backup onto a new PC.

## What Changes

- The backup check counts active event sources per kind, as the schema does. Other capabilities still allow one active provider.
- Replacing an asset that a Data Overlays canvas uses requires a still image. Other media is refused with `INVALID_ASSET_REPLACEMENT` before stored bytes change, as for Timers and Music. Canvases show only still images in the editor, the browser source and the desktop overlay.
- The backup check names the canvas and the asset when a canvas image is missing or is not a still image, so someone already in that state can find and fix it.
- Export creates the starter alert set first when no set exists, through the alert set service that already owns it.

## Capabilities

### Modified Capabilities

- `configuration-backup-restore`: which valid states must export.
- `asset-library-management`: compatible replacement for Data Overlays images.

## Impact

- `apps/server/src/modules/backup/`, `apps/server/src/http/routes/assets.ts`, `apps/server/src/modules/alerts/alert-set-management-service.ts` (`ensureStarterSet` becomes public) and the runtime composition, with tests.
- No change to the database, archive format, UI or error codes. The Settings backup summary runs the same export, so opening Settings can now create the starter set.
- Not fixed automatically: a canvas image that was already replaced by other media. Replace the asset with a still image, or choose another image on the canvas.
