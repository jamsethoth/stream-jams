## ADDED Requirements

### Requirement: Each Module Owns Its Bus Consumer
Alerts, Screen Effects, Timers and Videos SHALL each define their own bus consumer inside their module, and runtime composition SHALL register it directly with the bus. One module's consumer SHALL NOT build, wrap or deliver to another module's consumer. Moving a consumer SHALL keep its persisted name.

#### Scenario: One event reaches three modules
- **WHEN** an event matches an alert, a Screen Effect and a timer rule
- **THEN** each module's consumer records its own `admitted` outcome for that event

#### Scenario: A module reports its own failure
- **WHEN** the Screen Effects or Timers consumer fails to handle an event and logs the failure under its module
- **THEN** that consumer's outcome is `failed` after one attempt
- **AND** the bus records no delivery failure, and the other consumers' outcomes do not change

#### Scenario: Runtime closes during a delivery
- **WHEN** the runtime closes while a consumer is handling a manually submitted event
- **THEN** the consumer's outcome is recorded before storage closes
