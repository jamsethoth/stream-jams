## ADDED Requirements

### Requirement: Domain Errors Map To HTTP In One Table
The server SHALL map domain errors thrown by converted route handlers to HTTP responses through one table, grouped by route-family scope and tried in order. A converted handler SHALL NOT catch an error only to translate it into a response. An error that no entry of its route's scope matches SHALL reach the app's error handler, which answers the table's global entries and otherwise returns a logged 500 with an error ID. Handlers whose catch also records, logs or answers every failure MAY keep their catch.

#### Scenario: Scoped domain error
- **WHEN** a converted route throws a domain error its scope maps
- **THEN** the response has that entry's status and body, without an error ID or a server error log

#### Scenario: Unmapped error
- **WHEN** a converted route throws an error its scope does not map
- **THEN** the app's error handler answers it as before: a mapped global response, or a logged 500 `INTERNAL_SERVER_ERROR` with an error ID
