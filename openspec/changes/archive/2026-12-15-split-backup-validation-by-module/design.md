## Context

Validation runs on export, on the Settings summary, on preflight and before replacement. `node:sqlite` is synchronous, and SQLite reports only the first rule a row breaks, with no way to ask for the rest.

## Decisions

- **The part map is explicit.** Columns are never read from the database. A new column stays out of archives until someone adds it, so a secret can't slip in. The September audit forbids unrestricted table reflection.
- **The real insert decides, the explanation is separate.** A refused row is copied into a temporary table without rules. `CREATE TABLE AS SELECT` drops constraints, so the copy holds every row. Each `CHECK`, unique key and reference of the real table is then asked which rows break it. If the copy can't explain a refusal, SQLite's own message is used. A gap in the explanation can shorten a message, but can't accept a bad archive or block a good one.
- **Value types are checked before the insert.** SQLite turns `"1"` into 1, keeps `""` in an integer column, and fills in an empty integer primary key.
- **Foreign keys are off during the load**, so every broken reference is listed.
- **Screen Effects are compared, not saved again.** The app lets an image be replaced by a GIF while an effect uses it, but saving that effect is refused. Checking by saving would stop a healthy install from exporting.
- **Rows that can't be loaded don't go through module code.** Their value, key and reference faults are still listed. Faults that only module code can see appear after the first ones are fixed.
- **Parser errors are replaced by fixed text**, because the parser quotes the value it failed on.

Rejected: a second hand-written rule set per module, which would still drift, and stopping at the first fault, which makes repairing an archive slow.

## Restore order

Restore inserts tables in the order of `backupParts`, so each part comes after the parts it refers to. Screen Effect sets come after the effects: the insert trigger puts a new effect in the active set, and during a restore there is none yet. A backup from before sets existed gets the Default set, and then every effect is added to it.

Tables appear in the archive in this new order. The archive format doesn't depend on table order, and checksums sort the keys.
