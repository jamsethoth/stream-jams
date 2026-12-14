## ADDED Requirements

### Requirement: Restorable Backup Schemas Follow The Current Schema
Restore preflight SHALL accept an archive whose schema version is an integer from 19 up to and including the app's current schema version, and SHALL reject any other schema version with the existing unsupported-schema blocker. Adding a migration SHALL NOT require editing the accepted range; per-version upgrades and typed preflight validation SHALL continue to decide whether the archive's rows restore.

#### Scenario: A migration is added
- **WHEN** the app's current schema advances by one migration
- **THEN** a backup made at the previous schema, or any schema from 19, passes the schema-version check without code changes to the accepted range

#### Scenario: Backup from a newer app
- **WHEN** an archive's schema version is above the app's current schema version
- **THEN** preflight blocks it as an unsupported schema before mutation

#### Scenario: Backup older than schema 19
- **WHEN** an archive's schema version is below 19
- **THEN** preflight blocks it as an unsupported schema before mutation
