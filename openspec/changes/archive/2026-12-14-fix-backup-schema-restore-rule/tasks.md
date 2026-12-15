# Tasks

## 1. Rule

- [x] 1.1 Replace the per-version branches in `isSupportedLegacySchema` with one rule: integer archive schema from 19 up to below current.

## 2. Verification

- [x] 2.1 Test a service at `currentSchemaVersion + 1`: an archive at the current schema preflights valid; schemas 19, 30 and current have no schema blocker; 18 and current + 2 are blocked. Confirmed failing against the old list.
- [x] 2.2 Existing backup tests (schemas 19 to 39, 43, 45, 46 and the schema-18 rejection) pass unchanged.
