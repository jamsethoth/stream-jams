## ADDED Requirements

### Requirement: Runtime Status Polling Follows One Rule
Management and Operator pages that poll runtime status SHALL poll through one shared polling module at the page's own interval. A loop SHALL NOT poll while the document is hidden, and SHALL refresh at once when the document becomes visible again. A loop SHALL NOT start a scheduled request while an earlier request is in flight, and SHALL apply only the response of its latest request. After consecutive failures a loop SHALL double its delay up to 15 seconds, and SHALL return to its interval after a success. When a refresh fails, the page SHALL keep the last known status, label it stale, and show one actionable error for the outage; a preview that only illustrates live data MAY fall back to its sample instead. A loop SHALL stop when its page unmounts.

#### Scenario: Hidden tab pauses polling
- **WHEN** the management tab is hidden
- **THEN** no status request is sent until the tab is visible again
- **AND** the page refreshes its status as soon as the tab becomes visible

#### Scenario: Slow response does not overlap
- **WHEN** a status request is still in flight at the next interval
- **THEN** no second request starts
- **AND** the next request is scheduled one interval after the slow response settles

#### Scenario: Outage backs off and is labelled stale
- **WHEN** the local service stops responding while a status page is open
- **THEN** the page keeps the last known status with a stale label and one actionable error
- **AND** retries wait 1, 2 and 4 intervals, and then no more than 15 seconds
- **AND** the first successful response clears the error and restores the page's interval

#### Scenario: Page command applies newer state
- **WHEN** a page command returns fresh status while a poll is in flight
- **THEN** the older poll response is discarded
- **AND** the refresh error clears and backoff ends
