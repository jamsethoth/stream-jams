# Proposal: One Actionable Error Builder For Management Pages

## Why

Management pages turn a failed request into an `ActionableManagementError` for `ManagementErrorBanner` and the failure toast. The shared builder `apps/web/src/management/foundation/actionable-error.ts` does this for seven importers, but eleven pages kept their own copies. The copies disagree on where the reference ID comes from, whether the server's next step is shown, whether Diagnostics is linked, and what a non-Error cause says. So the same server failure reads differently from page to page.

This is candidate 4 of the architecture review of 2026-12-14 (`C:\StreamJamsDev\briefs\architecture-review-2026-12-14-stream-jams.html`, card `c4`).

## The copies on origin/main af9d8c7f

| Copy | Reference ID from | Server `nextStep` | Diagnostics link | Non-Error cause text |
| --- | --- | --- | --- | --- |
| Shared builder | server `referenceId`, else generated `ui-…` | shown | always | "The request failed for an unknown reason." |
| `alerts/AlertSetsPage.tsx` | the shared builder, plus a reference read from the message text | shown | always | shared |
| `alerts/editor/AlertEditorPage.tsx` | HTTP error, else message text, else generated `ui_…` that the page posts to Diagnostics | shown | none | "The request failed for an unknown reason." |
| `alerts/safety/AlertSafetyPage.tsx` | any `referenceId`, else message text, else none | shown | only with a reference | thrown string, else "The operation did not complete." |
| `audio/AudioOutputsPanel.tsx` | HTTP error, else none | shown | none | thrown string, else "The operation did not complete." |
| `home/HomePanel.tsx` | any `referenceId`, else none | ignored | none | "The request failed for an unknown reason." |
| `music/MusicSourcesPage.tsx` | any `referenceId`, else none | ignored | only with a reference | none |
| `providers/ProviderPage.tsx` | any `referenceId`, else none | shown | none | "The request failed for an unknown reason." |
| `settings/AutomationSettingsPanel.tsx` | HTTP error, else none | ignored (fixed page text) | none | "The local service did not respond." |
| `settings/EventReplaySettings.tsx` | none | ignored | none | "The operation did not complete." |
| `settings/OverlaySurfacesPanel.tsx` | HTTP error, else none | shown | none | "The operation did not complete." |
| `settings/SettingsPanel.tsx` | message text (`err_…`) only | ignored | none | thrown string, else "The operation did not complete." |

Every management API client throws `ManagementHttpError` with `referenceId` set, and no client error message contains a reference, so reading a reference from message text never finds one that the property did not already carry.

## Decision

On 2026-12-14 the maintainer chose the shared builder's current rule for every page:

- the server's reference ID when sent, else a generated `ui-…` reference;
- the server's `nextStep` when sent, else the page's own;
- always an `Open Diagnostics` link for the reference;
- "The request failed for an unknown reason." when the thrown value is not an `Error`.

## What Changes

- The eleven local copies are deleted; each page calls `actionableError(error, summary, nextStep)` from `foundation/actionable-error.ts`.
- The shared builder's return type states that `referenceId` is always a string, so the Alert editor can keep posting browser-made references to Diagnostics. The editor's report gate accepts both the shared `ui-` and its purpose-built `ui_` prefixes.
- Five calls passed a message string on purpose, not a thrown value: three empty-name checks in Audio outputs and the backup size and structure checks in Settings. They now pass `new Error(message)`, as the Alert editor and Screen effects already do, so their text is unchanged under the shared fallback.
- Visible changes, only on a failure:
  - Alert editor, Alert safety, Audio outputs, Home, Music sources, Providers, Automation, Event replay, Overlay surfaces and Settings show a reference and an `Open Diagnostics` link on every action error. Before, most showed only server references and no link.
  - Home, Music sources, Automation, Event replay and Settings show the server's next step when it sends one.
  - Automation errors show their time.
  - The Alert editor's generated references read `ui-…` instead of `ui_…`.
  - Thrown non-Error values read "The request failed for an unknown reason." on every page.
  - A page that passes `null` on purpose, for a local condition with no thrown value, shows no cause line. ProviderPage already did this; the Audio outputs and Overlay surfaces navigation guards drop their "The operation did not complete." line. This is how the work reads the maintainer's fallback answer, which named thrown values.
- Every page now writes one `console.error` line with the reference for each action error, as the shared importers already did.

## Out Of Scope

- `videos/VideoQueuePanel.tsx` `queueError` keeps its own `QueueError` type. Its banner renders `message` and an optional reference, and its doc comment states that queue failures skip console logging. Moving it to the shared builder changes its type's consumers.
- Purpose-built builders stay: `missingActiveTtsProviderError`, `moderationPreviewError` and `uploadError`.
- Generated `ui-…` references are still only written to the browser console, except in the Alert editor, which posts them. Recording them on the server is not part of this decision.
