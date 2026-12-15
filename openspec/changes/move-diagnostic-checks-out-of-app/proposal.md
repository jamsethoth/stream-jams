# Proposal: Keep Feasibility Checks Out Of The Installed App

## Why

The Videos mirror and camera effects feasibility checks are support tools, but they ship to every user. `apps/desktop/src/main.ts` imports both and branches on their switches, including the GPU decision, and the desktop build puts the camera check's pages, MediaPipe WASM and models into `dist/`, which staging copies whole into the runnable folder and the setup wizard. That is about 20 MB of check output in every install, and check code on the app's start path. The camera check also imports the video mirror check's mailbox and timestamp strip.

The 2026-12-14 architecture review (candidate N4) found this. The maintainer approved it on 2026-12-14: checks do not ship to users, both stay as support tools, and BL-068's planned instrumented camera re-run must still be possible from a dev checkout.

## What Changes

- Both checks move under `apps/desktop/src/diagnostic-checks/`, with their own Electron entry (`check-entry.ts`) and TypeScript project. The shared mailbox and timestamp strip move to `diagnostic-checks/shared/`, so neither check depends on the other.
- `main.ts` no longer imports or branches on either check; the app's GPU choice is the saved preference only.
- The check build (`apps/desktop/build-checks.mjs`) writes the check, its pages, MediaPipe's WASM and the pinned models to `apps/desktop/dist-checks/`, which staging never copies. The app build no longer builds them.
- Desktop staging fails if the staged app contains check code or models.
- `corepack pnpm desktop:checks --video-mirror-check [--video-mirror-check-gpu]` or `--camera-effects-check` builds and starts a check from a dev checkout. The packaged app's check switches go away.

## Out Of Scope

- Changing either check's behaviour, GPU handling, pages or results.
- The BL-103 camera-check refusal while production OBS runs; it now belongs in the check entry.

## Impact

- `apps/desktop` (entry, tsconfigs, build scripts, `main.ts`), `scripts/stage-desktop.mjs` and its guard `scripts/desktop-stage-guard.mjs`, `.github/workflows/ci.yml`, root `tsconfig.json`, `package.json`, `eslint.config.js`, `.gitignore`.
- Runbooks: `docs/verification/camera-effects-feasibility.md`, `docs/verification/video-mirror-feasibility.md`; BL-068 and BL-103 rows in `docs/backlog.md`; a dated note in `docs/engineering/dev-environment-isolation.md`.
