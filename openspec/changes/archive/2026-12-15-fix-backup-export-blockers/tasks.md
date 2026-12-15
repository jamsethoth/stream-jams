# Tasks

## 1. Server

- [x] 1.1 Count active event sources per kind in the backup check; keep one active provider for other capabilities.
- [x] 1.2 Refuse replacing an asset used by a Data Overlays canvas with anything but a still image.
- [x] 1.3 Repeat that check where the asset record is saved, so a canvas saved during the replacement is covered (Codex review of #256).
- [x] 1.4 Name the canvas and asset in the backup blocker.
- [x] 1.5 Create the starter alert set before export when no set exists.

## 2. Tests

- [x] 2.1 Two event-source kinds active validate; a second Streamer.bot or a second text-to-speech provider is refused.
- [x] 2.2 GIF and audio replacements are refused without changing stored bytes; a still image is accepted.
- [x] 2.3 A fresh runtime exports, and restores onto an install without alert sets, over HTTP.

## 3. Verification

- [x] 3.1 `corepack pnpm lint`, `corepack pnpm typecheck`, `corepack pnpm test` and `corepack pnpm build` (two web tests hit the 5 s timeout in the full run and pass alone).
- [x] 3.2 Live check on the dev instance with an empty home: export, canvas image replacement, preflight and restore; export with both event sources active used planted rows.
