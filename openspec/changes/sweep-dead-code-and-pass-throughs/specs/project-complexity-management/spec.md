## ADDED Requirements

### Requirement: Runtime Teardown Has One Owner
The server SHALL keep tracked background work and teardown order in one runtime lifecycle module. On close it SHALL stop accepting tracked work, run every registered cleanup newest first even when some fail, wait for tracked work that is still running, and close storage last.

#### Scenario: Tracked work outlives the cleanups
- **WHEN** the runtime closes while tracked work is running
- **THEN** every registered cleanup runs, the work and any failure report finish, and only then does storage close

#### Scenario: Work requested while closing
- **WHEN** a cleanup or a draining task requests more tracked work after closing starts
- **THEN** that work does not run

#### Scenario: Cleanup failure
- **WHEN** one cleanup fails
- **THEN** the remaining cleanups and the storage close still run, and close reports the failure

### Requirement: Test-Only Implementations Stay Out Of Production Modules
An in-memory repository that only tests use SHALL live in test support or beside the tests, not in a production module or a package's public exports. A service whose production composition always supplies a durable repository SHALL require that repository instead of falling back to an in-memory one.

#### Scenario: Durable repository omitted
- **WHEN** code builds the overlay access service without a repository
- **THEN** typechecking fails

#### Scenario: In-memory storage by design
- **WHEN** production composition relies on an in-memory repository, as it does for management sessions
- **THEN** that repository stays in the production module
