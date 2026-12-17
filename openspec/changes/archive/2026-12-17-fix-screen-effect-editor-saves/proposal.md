## Why

Reading the Screen Effects editor on 2026-12-16 found four save problems (backlog BL-119). The maintainer approved fixing them in the editor's existing page, with the behaviour and wording of the Alert editor session. All four are now reproduced by tests that fail on the old code.

## What Changes

1. **Save and leave for a live effect.** It was always refused, with a message to cancel and use Save. It now opens the same review as Save, and leaves once the reviewed save succeeds. Cancelling the review, or a failed save, returns to the leave dialog with the reason.
2. **A save that answers late.** After another effect was opened, the answer landed on that effect, so it showed the first effect's saved baseline. Each effect now gets its own editor instance, so the answer is dropped.
3. **Save and leave during a running save.** It reported validation errors that did not exist. It now says another save is in progress.
4. **The set went live after the editor opened.** Save showed "was not saved" beside the review. The review now opens without an error, and it also opens for Save and leave.

Opening another effect now also resets the inspector tab and open dialogs, because the editor instance is new.

## Left Alone

- Live status is still read when the editor opens. The server refuses an unconfirmed live save, and fix 4 turns that refusal into the review, so a stale status costs one request, not a wrong save.
- A Revert button (BL-122), a narrower review (BL-123), sharing history code (BL-120) and stale-copy detection (BL-121).
- The server.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `screen-effects`: one added requirement for the editor's save flow.

## Impact

- `apps/web/src/management/screen-effects/ScreenEffectEditor.tsx` and its test.
- `docs/backlog.md`: BL-119 removed.
- No dependency or bundle budget change.
