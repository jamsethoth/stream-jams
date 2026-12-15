# One in-memory management test adapter

Approved 2026-12-14 as architecture-review candidate 3. Tests only: routes, schema, production components and visible workflows do not change.

## Goal

`stories/mock-apis.ts` (`createStoryManagementApi`) is the only in-memory `ManagementApi`. Adding a `ManagementApi` method touches the interface plus HTTP adapter (`management/management-api.ts`) and the story adapter, not every test that renders the management shell.

## Steps

- [x] `App.test.tsx`: delete the local `ManagementApi` and asset fakes; use `createStoryManagementApi` and `createStoryAssetApi` with explicit empty asset lists.
- [x] `ManagementApp.test.tsx`: delete the local `ManagementApi` fake. Keep the test's provider and diagnostics data as explicit overrides, and use `vi.spyOn` for every method a test asserts on or re-stubs. The local asset fake becomes `createStoryAssetApi` overrides. The local Screen Effects fake stays: no shared story Screen Effects adapter exists.
- [x] `SettingsPanel.test.tsx`: drop `vi.mock("./overlay-surfaces-api.js")`; a test wrapper passes an empty `surfaceApi` through the existing prop.
- [x] `OperatorApp.test.tsx`: drop `vi.mock("videos-api.js")`; a test wrapper passes an idle `videosApi` through the existing prop. The default-client test stubs `fetch` and asserts that a submission posts to `/videos/live/requests?from=operator`.

## Acceptance

- No assertion deleted or weakened; the one rewritten assertion (Operator attribution) now checks the request the default client sends instead of the factory's arguments, and fails if the attribution is removed.
- Gates: lint, typecheck, full Vitest suite, `build-storybook`, `test-storybook:ci`.
