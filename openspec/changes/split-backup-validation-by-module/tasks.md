# Tasks

## 1. Parts and loader (first pull request)

- [x] 1.1 Add the `BackupPart` type, the scratch loader and the list of parts.
- [x] 1.2 Add one part beside each repository that owns portable tables.
- [x] 1.3 Test that every migrated table and column is listed or named as local.
- [x] 1.4 Test that several faults in one row are all listed, also when a value is empty or unreadable.
- [x] 1.5 Test that every damaged archive the hand-written checks refuse is refused by the parts.
- [x] 1.6 Lint, typecheck, test, build and an independent Codex review.

## 2. Switch over (second pull request)

- [x] 2.1 Validate with the parts in `SqliteConfigurationSnapshotRepository` and use their table map for export and replacement.
- [x] 2.2 Delete the hand-written checks and the side-by-side test. Update assertions whose wording changed.
- [x] 2.3 Validate one long-used backup chosen by the maintainer.
- [x] 2.4 Live check on the dev instance with an empty home: export, preflight, restore and a damaged archive.
- [x] 2.5 Lint, typecheck, test, build and an independent Codex review.
