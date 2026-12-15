## ADDED Requirements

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
