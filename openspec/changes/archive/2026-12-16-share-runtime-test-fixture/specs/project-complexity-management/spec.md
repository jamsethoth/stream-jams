## ADDED Requirements

### Requirement: Runtime Composition Exposes Only What Production Reads
The server's runtime composition type SHALL declare only the members that production code reads. Members that only tests read SHALL be declared on a separate internals type and reached through a test-support function that names its purpose.

#### Scenario: Production code reads an internal
- **WHEN** production code reads a member that only the internals type declares, such as the database
- **THEN** typechecking fails

#### Scenario: Composition stops returning an internal
- **WHEN** runtime composition no longer returns a member the internals type declares
- **THEN** typechecking fails

### Requirement: Runtime Tests Share One Setup
Server tests that start a whole runtime SHALL use the shared runtime fixture, which supplies a temporary home, a web build, default doubles and cleanup. Each test SHALL state only what differs. A test of profile selection itself MAY build its own runtime.

#### Scenario: Test profile
- **WHEN** the fixture starts a runtime
- **THEN** it runs in the test profile with a temporary home, the run's credential prefix, and the test port or, when it listens, a free port

#### Scenario: Failing test
- **WHEN** a test that uses the fixture fails before it closes its runtime
- **THEN** the runtime is closed and its temporary home is deleted
