# Proposal: Share One Runtime Test Fixture And Narrow The Composition Interface

## Why

The 2026-12-14 architecture review (candidate 12, card `c12`) found that `RuntimeAppComposition` exposes 25 members, of which production reads 8. The rest are there for tests. Seven server test files each build a whole runtime by hand, with their own temporary home, stub web build, fakes and cleanup, and most start it in the production profile. The maintainer approved the candidate on 2026-12-16.

## What Changes

- `RuntimeAppComposition` carries only what the CLI, the desktop worker and `startLocalRuntime` read: `app`, `configStore`, `playbackOperationsService`, `runtimeSecretStoreStatus`, `recordDesktopDiagnostic`, `syncEventSourceRuntime`, `scheduleEventReplay` and `close`.
- The members only tests read move to `RuntimeCompositionInternals`. Tests reach them through `runtimeInternals()` in `apps/server/src/test-support/runtime-fixture.ts`, or through the fixture. `desktopConfigService` and `managementSessionService`, which nothing reads, are dropped from the type and from the returned object. The rest of the object doesn't change.
- `createRuntimeFixture` supplies a temporary home, a stub web build, a config file, in-memory secrets and Twitch doubles that refuse calls. `useRuntimeFixture` and `composeTestRuntime` add cleanup when a Vitest test ends, pass or fail. `createProviderSecurityRuntimeFixture` is now the listening version of the same setup.
- Every runtime the fixture starts uses the test profile: its own home, the run's credential prefix, and the test port or, when it listens, a free port. Before, most tests passed an empty environment, which means the production profile on a temporary home.
- Fakes that behave the same have one copy in `apps/server/src/test-support/runtime-fakes.ts`. The two `StaticConfigStore` copies in the runtime tests are replaced by the real `FileConfigStore` on the temporary home.

## Left In Place

- `runtime-profile-isolation.test.ts` keeps its own setup: it checks the dev and production profiles, which the fixture never starts. `runtime-import.test.ts` doesn't start a runtime.
- `web-shell.test.ts` keeps its own web build: it tests the routes, not a runtime, and its manifest has a vendor chunk.
- Fakes whose differences a test depends on, including the read-counting config store in `start-server.test.ts`.
- The Playwright specs that start the built runtime themselves keep their setup. Those that read internals start it with `startTestRuntime()`, which is `startLocalRuntime` in the test profile with the internals in reach.

## Impact

- `apps/server` tests and test support, the type of the composition, and the Playwright specs that read internals. No change to runtime behaviour, startup or shutdown order, HTTP, WebSocket, schema or config.
