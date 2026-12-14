# Tasks

## 1. Shared rule

- [x] 1.1 Add `packages/core/src/node/runtime-profile-rules.ts` with production locations, `canonicalPath`, `isInsideOrEqual` and `testCredentialPrefixPattern`; build it through `packages/core/tsconfig.node.json` (Node types only there) and export it as `@stream-jams/core/runtime-profile-rules`; add the Vitest alias.
- [x] 1.2 Server `runtime-profile.ts` imports it and drops its copies.
- [x] 1.3 test-support `environment-safety.ts`, `obs-instance-guard.ts` and `test-credentials.ts` import it; delete the copies and the unused `ProductionLocations.port` and `.credentialPrefix`.
- [x] 1.4 Desktop `resolveDesktopUserData` uses the shared realpath check; add a test where a junction (Windows) or directory symlink inside the dev path leads to the production profile. Confirmed failing against origin/main's `desktop-profile.ts` and passing after.

## 2. Verification

- [x] 2.1 Lint, typecheck, build and unit tests pass, including the runtime-profile, environment-safety, `runtime-profile-isolation` and desktop isolation check script tests. Under parallel-session load the full run had 11 timeouts in 7 web and Videos files that do not use the rule; all 7 passed when rerun alone.
- [x] 2.2 The rebuilt dev server starts on the dev profile (health on 39287, `dev` marker), and the desktop dev profile starts with `%APPDATA%\Stream Jams Dev` and its owned service healthy on 39287. Both used a fresh dev home: the shared `C:\StreamJamsDev\home` database carries migration 048 from the unmerged data-overlays branch, which main refuses after the profile checks pass.
