# Tasks

## 1. Shared setup

- [x] 1.1 Move the fakes used by more than one file, or by the fixture, to `runtime-fakes.ts`.
- [x] 1.2 Add `createRuntimeFixture`, `useRuntimeFixture` and `composeTestRuntime`; build the provider-security fixture on them.
- [x] 1.3 Test that the fixture starts in the test profile and cleans up after a failed test.

## 2. Tests

- [x] 2.1 Move the runtime test files that build a runtime by hand onto the fixture, without changing what they assert.
- [x] 2.2 Compare test names and counts before and after.

## 3. Interface

- [x] 3.1 Narrow `RuntimeAppComposition` to what production reads, with the compiler as the check.
- [x] 3.2 Give tests and Playwright specs the internals through `runtimeInternals()`.

## 4. Verification

- [x] 4.1 Lint, typecheck, the full Vitest suite, build and the `node --test` scripts.
- [x] 4.2 The Playwright and desktop specs that use the fixture or the service.
- [x] 4.3 Live check on the dev instance with a throwaway home: start, `/manage`, clean shutdown.
- [x] 4.4 Server suite time before and after.
