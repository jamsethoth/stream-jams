## Why

A Codex review of #277 found that the spec and the Alert editor disagree in one case. When the draft is edited while a save is running and the server then asks for a live review, the spec says confirming sends "the same draft". The editor sends the newer one.

The editor is right: the review describes the draft that is in the editor, so confirming must send what was reviewed. No test covered this.

## What Changes

- The spec says that confirming sends the draft in the editor, and gains a scenario for an edit made before the server asks for a review.
- A session test pins it.

No app code or behaviour changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `alert-configuration-management`: one corrected scenario and one added scenario in the live review requirement.

## Impact

- `apps/web/src/management/alerts/editor/alert-editor-session.test.ts` and the spec.
