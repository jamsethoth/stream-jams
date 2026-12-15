## ADDED Requirements

### Requirement: Packaged App Excludes Diagnostic Checks
The staged desktop app, the runnable folder and the setup wizard SHALL contain no feasibility check code, check pages, MediaPipe WASM or check models. Desktop staging SHALL fail with the offending path when the staged app contains any of them. The checks SHALL remain runnable from a dev checkout through their own Electron entry, which the app's main process does not import.

#### Scenario: Staging a clean build
- **WHEN** the app is built and staged
- **THEN** staging succeeds and the staged app contains no `diagnostic-checks`, `video-mirror-check`, `camera-effects-check` or `mediapipe` folder and no `.task`, `.tflite` or MediaPipe WASM file

#### Scenario: Check output left in the app build
- **WHEN** the app's `dist/` still holds check output from an older build
- **THEN** staging fails, names the path, and says to delete `apps/desktop/dist` and rebuild

#### Scenario: Running a check from a dev checkout
- **WHEN** a developer runs `corepack pnpm desktop:checks --camera-effects-check`
- **THEN** the check builds into `apps/desktop/dist-checks/` and starts with GPU acceleration on and its own temporary profile, as it did as an app switch
