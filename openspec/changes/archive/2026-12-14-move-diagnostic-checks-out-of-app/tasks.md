# Tasks

## 1. Separate entry

- [x] 1.1 Move both checks under `apps/desktop/src/diagnostic-checks/` and the mailbox and timestamp strip (with their test) to `diagnostic-checks/shared/`.
- [x] 1.2 Add `diagnostic-checks/check-entry.ts` with the checks' switches and GPU handling, and its own TypeScript project building to `dist-checks/`; exclude it from the app project; add it to the root references and the desktop `typecheck`.
- [x] 1.3 Remove the check imports, switches and GPU branch from `main.ts`.
- [x] 1.4 Move the camera check page, WASM and model build from `build-audio.mjs` to `build-checks.mjs`; add the `desktop:checks` script.

## 2. Packaging guard

- [x] 2.1 Staging fails when the staged app holds check folders, models or MediaPipe WASM. Confirmed failing against origin/main's `dist/` (`dist\camera-effects-check`) and passing after a clean build.
- [x] 2.2 The staging guard lives in `scripts/desktop-stage-guard.mjs` with a unit test (`desktop-stage-guard.test.mjs`): a clean stage passes; check folders, `dist-checks`, `.task`/`.tflite` models, MediaPipe WASM and links fail. Staging also refused a planted `dist/planted.tflite` live.
- [x] 2.3 CI `validate` builds the check pages and verifies the pinned models with `pnpm desktop:checks:build`, since the app build no longer does.

## 3. Verification

- [x] 3.1 Lint, typecheck, unit tests and build pass.
- [x] 3.2 `desktop:package` stages and packages; `.stage` shrinks from 110,959,054 to 90,489,905 bytes.
- [x] 3.3 Both checks start from `corepack pnpm desktop:checks` with their GPU handling (video mirror software by default and hardware with `--video-mirror-check-gpu`; camera check hardware), using Chromium's fake camera; the real camera was not opened.
- [x] 3.4 The rebuilt packaged app starts with an isolated dev profile, and `tests/desktop/runtime.spec.ts` passes.
- [x] 3.5 CI `windows-desktop` and package jobs are green on the PR (run 49326044310).

## 4. Docs

- [x] 4.1 Update both check runbooks, the BL-068 and BL-103 backlog rows, and add a dated note to the isolation evaluation.
