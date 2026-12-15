## Why

Backup validation is about 800 lines of hand-written checks in one file. They repeat rules that the database schema and the modules already own: unique keys, references, value ranges and row formats. The copies drift. PR #256 fixed two cases where a healthy install could not export because its copy was out of date. Adding a table means editing code far from the module that owns it.

Architecture candidate 8 (audit of 2026-12-14). The maintainer chose option A after a prototype compared both validators on 3,985 damaged archives.

## What Changes

- Each module gets a backup part beside its repository. The part lists the module's portable tables and columns by hand, and holds only rules that the schema can't hold.
- Validation loads the archive into a temporary in-memory database with the current migrations, then reads it back through the modules. The installed database isn't touched.
- Validation lists every fault it finds in a row, including rows with an empty or unreadable value, and every complaint a module has about one document.
- A test fails when a migration adds a table or column that no part lists and the test doesn't name as local.
- Screen Effect sets named "ÉTÉ" and "été" can be exported. The app accepts both names, but today's check refuses them, so export fails.
- Some blocker messages change their wording. References name the row and column: `alert_variants[0].audio_asset_id references missing asset_metadata "x".`

Two pull requests:

1. Add the parts and the loader. Tests run them beside today's checks. The app still uses today's checks.
2. Use the parts in the app and delete the hand-written checks.

## Capabilities

### Modified Capabilities

- `configuration-backup-restore`: drift check for whole tables, and the full fault list.

## Impact

- `apps/server/src/modules/backup/` and one `*-backup-part(s).ts` file in each module with portable tables. Five row mappers become exported.
- No change to the archive format, the database, HTTP routes, UI or error codes.
- Validation takes longer. In the prototype it went from 13 to 48 ms for 1,258 records and the whole preflight from 214 to 248 ms.
