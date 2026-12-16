# Tasks

## 1. Shared setup

- [ ] 1.1 Move the fakes used by more than one file, or by the fixture, to `runtime-fakes.ts`.
- [ ] 1.2 Add `createRuntimeFixture`, `useRuntimeFixture` and `composeTestRuntime`; build the provider-security fixture on them.
- [ ] 1.3 Test that the fixture starts in the test profile and cleans up after a failed test.

## 2. Tests

- [ ] 2.1 Move the runtime test files that build a runtime by hand onto the fixture, without changing what they assert.
- [ ] 2.2 Compare test names and counts before and after.

## 3. Interface

- [ ] 3.1 Narrow `RuntimeAppComposition` to what production reads, with the compiler as the check.
- [ ] 3.2 Give tests and Playwright specs the internals through `runtimeInternals()`.

## 4. Verification

- [ ] 4.1 Lint, typecheck, the full Vitest suite, build and the `node --test` scripts.
- [ ] 4.2 The Playwright and desktop specs that use the fixture or the service.
- [ ] 4.3 Live check on the dev instance with a throwaway home: start, `/manage`, clean shutdown.
- [ ] 4.4 Server suite time before and after.
