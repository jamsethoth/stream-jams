## ADDED Requirements

### Requirement: Alert Configuration Has One Write Path
Alert configuration writes SHALL go only through the Alert Set management routes, which commit through the Alert Set aggregate mutation store, so no Alert rule exists without its editor document. The server SHALL NOT register the legacy routes `/alerts/rules` and `/alert-collections`, under any method or sub-path. Requests to them SHALL get the server's normal 404 response for an unknown route, with no special stub, and SHALL NOT change stored Alert configuration.

This removal is an intentional public route change approved by the maintainer on 2026-12-14, not a simplification under the `project-complexity-management` requirement "Simplification Preserves Runtime Behavior". The maintainer accepted that callers outside the repository, such as Streamer.bot actions or Stream Deck buttons, were not checked. `GET /alerts/activation` and `POST /alerts/test` are unaffected.

#### Scenario: Retired rule route
- **WHEN** an authenticated management client sends `GET /alerts/rules` or `POST /alerts/rules`
- **THEN** the server answers `404` with its normal unknown-route body
- **AND** the stored Alert rules are unchanged

#### Scenario: Retired collection route
- **WHEN** an authenticated management client sends `PATCH /alert-collections/<set id>/enabled`
- **THEN** the server answers `404` with its normal unknown-route body
- **AND** the stored Alert Sets are unchanged

#### Scenario: Alert Set rename uses the aggregate
- **WHEN** a management user renames an Alert Set
- **THEN** the new name is committed through the Alert Set aggregate mutation store, guarded by the stored set
- **AND** the set keeps its active or inactive state

#### Scenario: First Alert call creates a set
- **WHEN** the first Alert call on a profile with no Alert Sets creates a set
- **THEN** the active starter set is created first and the new set is created inactive
- **AND** the profile has exactly one active Alert Set, so configuration backup can export

#### Scenario: Activation read remains
- **WHEN** an authenticated management client sends `GET /alerts/activation`
- **THEN** the server answers `200` with the active Alert Set and the individually disabled rules
