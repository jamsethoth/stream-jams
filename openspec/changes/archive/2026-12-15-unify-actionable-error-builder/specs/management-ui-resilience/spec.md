## ADDED Requirements

### Requirement: Management Action Errors Follow One Rule
Management pages SHALL build an action error from a failed request through the one shared builder. The error SHALL carry the server's reference ID when the failure has one, else a generated browser reference. It SHALL show the server's next step when the failure has one, else the page's own next step. It SHALL link to Diagnostics for its reference. When the thrown value is not an `Error`, the cause SHALL read "The request failed for an unknown reason." When a page passes no cause on purpose, for a local condition, the error SHALL show no cause line. Purpose-built errors for a single page condition MAY keep their own builder.

#### Scenario: Server failure with reference and next step
- **WHEN** a management request fails with a server reference ID and next step
- **THEN** the page shows that reference, that next step and an `Open Diagnostics` link to `/manage/diagnostics?reference=<reference>`

#### Scenario: Failure without a server reference
- **WHEN** a management request fails without a server reference ID or next step
- **THEN** the page shows a generated `ui-` reference, its own next step and an `Open Diagnostics` link for that reference

#### Scenario: Thrown value is not an Error
- **WHEN** a management action rejects with a value that is not an `Error`
- **THEN** the cause reads "The request failed for an unknown reason."
