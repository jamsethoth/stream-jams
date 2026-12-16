# project-complexity-management

## Purpose

Keep project-level implementation and test structure simple without changing runtime behavior.
## Requirements
### Requirement: Unsupported Wrappers Are Removed

The system SHALL NOT keep production wrapper modules that only delegate to one existing function and have no independent behavior, configuration, or boundary value.

#### Scenario: One-call registry wrapper is removed

- **WHEN** runtime composition needs the default overlay module registry
- **THEN** it imports the existing core registry factory directly instead of calling a server-side wrapper with one caller

### Requirement: Management HTTP Mechanics Are Shared

The system SHALL use one small web management HTTP helper for repeated management-session creation, CSRF headers, JSON request bodies, response parsing, and HTTP error handling across web API clients.

#### Scenario: Web clients share session and JSON request code

- **WHEN** management and alert configuration API clients make authenticated JSON requests
- **THEN** both clients use the shared helper for session, CSRF, fetch, JSON parsing, and error handling

### Requirement: Web DTO Types Reuse Core Contracts

The system SHALL reuse exported core alert and normalized event types in web alert API code wherever the web contract matches the core contract.

#### Scenario: Core alert shape drift is caught by typecheck

- **WHEN** a shared alert, variant, collection, condition, or normalized event type changes in `@stream-jams/core`
- **THEN** the web alert configuration API typecheck fails unless the web client remains compatible or documents an intentional UI-specific narrowing

### Requirement: Wizard Field Types Match Rendered Controls

Overlay module wizard field type definitions SHALL include only field kinds that are rendered correctly by the management UI or are used by a current module definition.

#### Scenario: Unsupported future field kinds are absent

- **WHEN** no current module uses `select`, `asset`, or `color` wizard fields and the management UI has no dedicated controls for them
- **THEN** those field kinds are not part of the wizard field type union or validation schema

### Requirement: Generic Test Doubles Are Shared When Repeated

The test suite SHALL place generic reusable test doubles in the existing test-support package when the same fake is duplicated across multiple test files.

#### Scenario: Secret-store fake is reused

- **WHEN** multiple server tests need an in-memory `SecretStore`
- **THEN** they import the shared test-support fake instead of carrying separate local `Map`-backed implementations

### Requirement: Simplification Preserves Runtime Behavior

The simplification SHALL NOT change public HTTP routes, WebSocket paths, overlay URLs, persisted database schema, config file shape, or visible management and overlay workflows.

#### Scenario: Existing validation remains green

- **WHEN** the simplification is implemented
- **THEN** typecheck, lint, unit tests, build, and any relevant Playwright tests pass without weakening or deleting behavior coverage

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

### Requirement: Domain Errors Map To HTTP In One Table
The server SHALL map domain errors thrown by converted route handlers to HTTP responses through one table, grouped by route-family scope and tried in order. A converted handler SHALL NOT catch an error only to translate it into a response. An error that no entry of its route's scope matches SHALL reach the app's error handler, which answers the table's global entries and otherwise returns a logged 500 with an error ID. Handlers whose catch also records, logs or answers every failure MAY keep their catch.

#### Scenario: Scoped domain error
- **WHEN** a converted route throws a domain error its scope maps
- **THEN** the response has that entry's status and body, without an error ID or a server error log

#### Scenario: Unmapped error
- **WHEN** a converted route throws an error its scope does not map
- **THEN** the app's error handler answers it as before: a mapped global response, or a logged 500 `INTERNAL_SERVER_ERROR` with an error ID

### Requirement: Remaining Route Catches Do More Than Map A Response
A route handler SHALL map domain errors through the domain error table unless its catch also records, logs, cleans up, continues after the failure, answers every failure with one bounded response, needs request data for the response, or translates to an error that the app's handler logs with an error ID.

#### Scenario: Catch only maps a response
- **WHEN** a route handler's failure needs only a status and a body taken from the error
- **THEN** the route wraps its handler with its table scope and has no catch of its own

#### Scenario: Subclass and base class in one scope
- **WHEN** a scope maps both a media capacity error and the media unavailable error it extends
- **THEN** the capacity error is answered with its own 503 response and not the base class's 404

#### Scenario: Surface settings error
- **WHEN** an overlay surface change is rejected
- **THEN** the app's error handler still logs it and the response still carries an error ID

### Requirement: Management Routes Have One Table
The management UI SHALL declare each route in one table entry that owns its path, query params, label, title, description, breadcrumbs, child links and page. Parsing a URL, building a URL, navigation and page rendering SHALL read that table and SHALL NOT branch on individual route ids. Each route's type SHALL carry only its own params and the shared diagnostic reference and fragment. The table SHALL load every page lazily, so each page stays out of the shell's bundle.

#### Scenario: URL round trip
- **WHEN** a management URL is parsed and the route is built back into a URL
- **THEN** a canonical URL is unchanged, including its query and fragment

#### Scenario: Unknown or malformed path
- **WHEN** a path matches no route, or an editor path segment cannot be decoded
- **THEN** Home opens

#### Scenario: Invalid route state
- **WHEN** code builds an editor route without its alert or effect, or gives a route another route's param
- **THEN** typechecking fails

#### Scenario: Page isolation
- **WHEN** the web app is built
- **THEN** no management page module is in the static import graph of the management shell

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

