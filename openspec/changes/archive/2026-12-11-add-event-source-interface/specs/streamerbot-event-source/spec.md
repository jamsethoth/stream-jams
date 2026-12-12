## MODIFIED Requirements

### Requirement: Expanded Streamer.bot Runtime Subscriptions
The Streamer.bot runtime SHALL discover and subscribe to the exact available Twitch category event names needed for the expanded canonical catalog, excluding alternate events that would create duplicate canonical progress notifications.

#### Scenario: Expanded Twitch events are available
- **WHEN** Streamer.bot discovery returns the supported gift, lifecycle, and stream event names
- **THEN** runtime subscription includes those exact discovered names with the existing canonical event selections

#### Scenario: Required expanded event is unavailable
- **WHEN** the active Streamer.bot instance omits one or more required expanded event names
- **THEN** the runtime stays connected and ready, and the event source shows a warning with a safe message naming the missing event names
- **AND** available supported events remain subscribed
