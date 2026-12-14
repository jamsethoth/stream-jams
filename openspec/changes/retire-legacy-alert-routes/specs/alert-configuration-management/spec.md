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

#### Scenario: Activation read remains
- **WHEN** an authenticated management client sends `GET /alerts/activation`
- **THEN** the server answers `200` with the active Alert Set and the individually disabled rules
