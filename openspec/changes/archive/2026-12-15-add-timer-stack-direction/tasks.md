# Tasks

## 1. Core

- [x] 1.1 Add optional `appearance.reverse` and `desktopPlacement.reverse` to the Timer types and strict schemas.
- [x] 1.2 Mirror slots and the overflow badge inside the reserved footprint for reversed browser and desktop geometry.

## 2. Management

- [x] 2.1 Replace Orientation with a four-way Stack direction select.
- [x] 2.2 Add a Desktop direction select that defaults to following the browser source.

## 3. Verification

- [x] 3.1 Core geometry tests: both orientations, unchanged footprint, badge before every card, desktop override, invalid values rejected.
- [x] 3.2 Editor unit test and Storybook stories for Bottom to top and Right to left.
- [x] 3.3 Playwright: saving Bottom to top reverses the live browser source while a desktop override keeps the desktop top to bottom.
- [x] 3.4 Maintainer checks a bottom-to-top stack in OBS and on the Windows desktop overlay. Checked December 15, 2026 at the maintainer's request with the packaged app in a disposable test profile, OBS 33.0.1 and a real monitor: with six running timers and four shown, the soonest was lowest, "+2 more" was above the stack and the source stayed 736 x 409; Desktop direction Top to bottom reversed only the desktop.
