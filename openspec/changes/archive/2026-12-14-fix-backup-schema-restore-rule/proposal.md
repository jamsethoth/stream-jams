# Proposal: One Rule For Restorable Backup Schemas

## Why

Restore preflight decides which older backup schemas it accepts in `isSupportedLegacySchema`. That decision was a hand-edited list with one branch per app schema version, extended by 18 commits. Its last branch covered app schemas 41 to 46, and main is at 46 (`currentSchemaVersion = migrations.length`). The next migration that forgets the list would make preflight reject every older backup with "Backup schema is not supported". No test covered that case, so CI would not catch it; only a user's failed restore would.

The 2026-12-14 architecture review (candidate N1) found this. The maintainer approved the fix on 2026-12-14.

## What Changes

- Preflight accepts an archive whose schema version is an integer from 19 up to, but not including, the app's current schema version, plus the current version itself. The rule follows `currentSchemaVersion`, so a new migration never edits it.
- Older (below 19) and newer (above current) schemas stay rejected with the existing blocker.
- Per-version upgrades stay in `upgradeLegacyConfiguration`, and typed preflight still blocks rows it cannot read.
- A test runs a service one schema ahead of this checkout, which simulates the next migration.

## Out Of Scope

- Changing which schemas restore today: for the current schema (46) the accepted range is unchanged.
- The `< 46` legacy profileless-source rules, the archive format and the snapshot table map.

## Impact

- `apps/server/src/modules/backup/configuration-backup-service.ts` and its test.
- No migration, route, UI or archive format change.
