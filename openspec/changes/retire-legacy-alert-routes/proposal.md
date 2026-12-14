# Proposal: Retire The Legacy Alert Write Routes

## Why

Stream Jams has two ways to write Alert configuration. The management UI uses the Alert Set management routes (`/management/alert-sets/...`, `/management/alerts/...`), which commit through the Alert Set aggregate mutation store, so every rule keeps its editor document and metadata. The older routes `/alerts/rules` and `/alert-collections` call the core `DefaultAlertService` mutation methods directly. They skip the mutation store and can create Alert rules with no editor document.

No caller of the legacy routes exists in `apps/web`, `apps/desktop`, `scripts`, the runbooks or the automation API docs. Only tests used them, to seed and read rules.

This is candidate 7 of the architecture review of 2026-12-14 (`C:\StreamJamsDev\briefs\architecture-review-2026-12-14-stream-jams.html`, card `c7`, "Open decisions" item 2).

## Decision

On 2026-12-14 the maintainer approved removing the public HTTP routes `/alerts/rules` and `/alert-collections`.

**Accepted risk:** callers outside the repository, such as Streamer.bot actions or Stream Deck buttons, were never checked. The maintainer accepted that any such caller will start getting `404 Not Found`.

This is an intentional public route change, not a simplification. The `project-complexity-management` requirement "Simplification Preserves Runtime Behavior" forbids simplification work from changing public HTTP routes; this change removes routes under its own OpenSpec change and decision instead.

## What Changes

- Remove every method of `/alerts/rules` (`GET`, `POST`, `PUT /:ruleId`, `PATCH /:ruleId/enabled`, `DELETE /:ruleId`, `PUT` and `DELETE /:ruleId/variants/:variantId`) and of `/alert-collections` (`GET`, `POST`, `PUT /:collectionId`, `PATCH /:collectionId/enabled`, `DELETE /:collectionId`). Requests to them get Fastify's normal 404, with no stub.
- Delete `apps/server/src/http/routes/collections.ts` and its test; drop its registration from `app.ts`.
- Alert Set rename commits through the aggregate mutation store, guarded by the stored set, like every other Alert Set command. It no longer calls `AlertService.updateCollection`.
- A commit refused because the set or alert it read has since changed raises a typed `AlertAggregateConflictError`. Alert Set commands and Alert editor saves answer it with `409 ALERT_CONFIGURATION_CHANGED` and a refresh-and-retry message. Before, it was a plain `Error` and became a `500`.
- Creating an Alert Set first seeds the active starter set when no set exists, as listing and reading sets already do. Before this, a profile whose first Alert call created a set got that inactive set and no starter, so it had no active set and backup export failed. One visible consequence: a first set named `Default` (in any letter case) is now rejected as a name conflict, because the starter set holds that name. Before, it was accepted.
- Shrink the core `AlertService` to the read side the app still calls: `listCollections`, `listRules`, `listActiveRules` (playback, outputs) and `getActivationState` (`GET /alerts/activation`). Delete `createCollection`, `updateCollection`, `setCollectionEnabled`, `deleteCollection`, `createRule`, `updateRule`, `setRuleEnabled`, `deleteRule`, `createVariant`, `saveVariant`, `deleteVariant`, the input schemas only they used, their error classes, and the now unused `generateId` dependency.
- Tests that seeded or read through the legacy routes use the management routes instead.

## Out Of Scope

- `GET /alerts/activation` and `POST /alerts/test` stay. They are not write paths for Alert configuration and were not part of the decision.
- Archived OpenSpec changes and dated plans keep their original text under the historical-record policy.

## Impact

- Public HTTP API: the routes above now return 404.
- `packages/core`: `AlertService` interface and exports shrink.
- `apps/server`: route registration, Alert Set rename and create, the Alert Set management service type, runtime construction of `DefaultAlertService`.
- No schema, config, overlay URL or management UI change.
