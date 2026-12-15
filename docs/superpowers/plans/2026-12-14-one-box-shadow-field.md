# One box-shadow field

Approved 2026-12-14 as architecture-review candidate N6. Refactor only: saved data, schemas, labels, accessible names and each editor's visible behaviour do not change, so there is no OpenSpec requirement delta.

## Goal

The card shadow added by PRs #185 and #188 has one validator and one set of management fields. Changing a limit or the Off rule touches `packages/core/src/shared/box-shadow.ts` or `apps/web/src/management/foundation/BoxShadowFields.tsx`, not three editors.

## Steps

- [x] `packages/core/src/videos/layout.ts`: `isValidVideosLayout` checks `shadow` with `boxShadowSchema.safeParse`; the hand-written `isValidShadow` is deleted. Its existing tests (bounds, whole numbers, 8-digit color, no extra keys, present-but-undefined) pass unchanged.
- [x] `foundation/BoxShadowFields.tsx`: `boxShadowNumberFields` (labels and limits from `boxShadowLimits`), `withoutBoxShadow` (the Off rule), `BoxShadowToggle` (On/Off, or Off + presets + Custom) and `BoxShadowInputs` (four numbers then the color; each editor passes its own input widgets, so commit-on-blur, error text and `data-timer-field` stay as they were).
- [x] Timers, Videos and Music use it. Music keeps Off/Subtle/Strong/Custom as presets passed to `BoxShadowToggle`, and its numbers now take their limits from `boxShadowLimits` (same values).
- [x] One Storybook story (`Management/Box Shadow Fields`) and a unit test for the preset logic. Editor stories and tests unchanged.

## Acceptance

- No editor test, story or Playwright assertion changed.
- Gates: lint, typecheck, web and core Vitest, `build-storybook`, `test-storybook:ci`, Playwright `video-output-placement`, `timers` and `music-editor` specs; live check on the dev instance toggles the shadow off and on in all three editors.
