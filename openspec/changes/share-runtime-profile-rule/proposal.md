# Proposal: One Runtime-Profile Rule For Refusing Production

## Why

The rule that keeps dev and test runs off the production install (BL-077) was written three times: in the server's `runtime-profile.ts`, byte for byte again in test-support's `environment-safety.ts` (with the production root, port and credential prefix restated, two of them in fields nothing read), and a third, weaker time in the desktop host's `desktop-profile.ts`. The desktop copy compared paths with `resolve()` only, so a junction or symlink leading to the production Electron profile passed it. The 2026-12-14 architecture review (candidate N3) found this by reading; the new desktop test reproduces it against the old code. The maintainer approved N3 on 2026-12-14.

## What Changes

- A node-only module, `@stream-jams/core/runtime-profile-rules` (`packages/core/src/node/`), owns the production locations (root, Electron profile, port, credential prefix), canonical containment (realpath of the nearest existing ancestor, case-folded on Windows) and the test credential prefix pattern. It builds through its own `tsconfig.node.json`, which alone gets Node types; core's main project excludes it.
- The server's runtime profile, the desktop Electron-profile refusal and test-support's environment guard, OBS guard and credential cleanup all import it. The copies and the unused `ProductionLocations.port` and `.credentialPrefix` fields are deleted.
- The desktop refusal now follows links and junctions.
- Refusal messages and test-support's fail-before-any-test behaviour are unchanged.

## Out Of Scope

- Any new refusal, or a change to which resources count as production.

## Impact

- `packages/core` (new subpath, `tsconfig.node.json`, `@types/node` dev dependency), `apps/server/src/config/runtime-profile.ts`, `apps/desktop/src/desktop-profile.ts`, `packages/test-support/src/{environment-safety,obs-instance-guard,test-credentials}.ts`, `vitest.config.ts`.
