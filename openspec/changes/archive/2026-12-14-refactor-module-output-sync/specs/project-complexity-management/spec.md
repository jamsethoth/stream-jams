## ADDED Requirements

### Requirement: Module Output Sync Has One Owner
The server SHALL keep overlay module output sync in one module keyed by module id. Each overlay module that pushes runtime state to outputs SHALL register its ordering (serialize or coalesce), an optional freshness version, an optional desktop step, and its after-commit action. Runtime composition SHALL construct the registrations and clean them up, and SHALL NOT repeat client selection, ordering, delivery or per-module commit dispatch for each module.

#### Scenario: Serialized syncs run in order
- **WHEN** a second sync is requested for a serialized module while the first is running
- **THEN** the second starts only after the first finishes, and both run

#### Scenario: Coalesced bursts collapse
- **WHEN** many syncs are requested for a coalesced module while one is running
- **THEN** they share one follow-up run, which includes test sources if any request asked for them

#### Scenario: Failures stay inside one module
- **WHEN** one module's sync fails
- **THEN** other modules still sync, and later syncs of the failed module still run

#### Scenario: Close drains output work
- **WHEN** the runtime closes after its change subscriptions are removed
- **THEN** queued and running syncs finish before the desktop overlay sink closes
