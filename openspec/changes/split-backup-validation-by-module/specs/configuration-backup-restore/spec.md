## MODIFIED Requirements

### Requirement: Configuration Round Trips Preserve Ordered Alert State

The system SHALL export and restore every portable alert-variant field, including `variant_order`, without changing variant order or default-variant semantics.

#### Scenario: Variant IDs do not match saved order

- **WHEN** a version-2 backup contains variants whose lexical ID order differs from their saved `variant_order`
- **THEN** restore recreates the same ordered variants
- **AND** the same variant remains the default alert variant after restore

#### Scenario: Portable snapshot schema drifts

- **WHEN** a migration adds a table, or adds a column to a portable table, that is absent from the owned backup mapping and is not explicitly allowlisted as local-only or regenerated
- **THEN** the backup schema-drift check fails before release

### Requirement: Restore Is Validated Before Mutation

The system SHALL inspect archive structure, versions, checksums, schemas, assets, and required capacity before enabling restore. It SHALL apply the current database schema's own rules and the owning modules' own validation to portable records, without reading or changing installed configuration.

#### Scenario: Invalid archive cannot be restored

- **WHEN** validation finds a malformed manifest, unsupported schema, checksum mismatch, invalid record, or missing required asset
- **THEN** restore remains disabled
- **AND** the system reports each blocker with its cause and corrective next step

#### Scenario: One record has several faults

- **WHEN** one record breaks several value, uniqueness, or reference rules
- **THEN** the system reports every one of them, including when another value of that record is empty or unreadable

#### Scenario: Screen Effect set names differ only by an accented letter's case

- **WHEN** the app has saved Screen Effect sets named "ÉTÉ" and "été"
- **THEN** the configuration can be exported and restored

#### Scenario: Unreadable value may be private

- **WHEN** a record holds unreadable JSON or a provider setting that is not allowed in a backup
- **THEN** the blocker names the record and does not repeat the value

#### Scenario: Valid archive shows impact summary

- **WHEN** archive validation succeeds
- **THEN** the system shows what configuration, providers, alert sets, assets, and preferences will be added or replaced before confirmation
