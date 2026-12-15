# overlay-browser-resilience Specification

## Purpose
Define bounded browser-overlay reconnection, playback cleanup, and transparent failure behavior.
## Requirements
### Requirement: Overlay Transport Reconnects After Interruption
The browser-source overlay SHALL reconnect after an unexpected WebSocket close using bounded backoff and SHALL stop reconnecting after the overlay is disposed.

#### Scenario: Socket closes unexpectedly
- **WHEN** an authorized overlay WebSocket closes while the browser source remains loaded
- **THEN** the client retries with increasing delays capped at 10 seconds
- **AND** a successful open resets the retry delay

#### Scenario: Overlay is disposed
- **WHEN** the overlay client is disposed
- **THEN** pending reconnect timers are cancelled
- **AND** no additional WebSocket is created

### Requirement: Fixed Profiles Scale To The Browser Viewport
Scene browser outputs for Alerts and Screen Effects SHALL render their fixed target profile in profile pixels, uniformly scaled to fit and centered within the actual transparent browser viewport. Music, Timers and Videos content browser outputs SHALL instead use their authoritative content canvas at one CSS pixel per configured unit, with transparent extra viewport area or clipping as defined by output-specific-module-rendering. Private desktop presentation SHALL retain its scene fit.

#### Scenario: Canonical viewport is used
- **WHEN** a scene browser viewport matches its selected fixed profile dimensions
- **THEN** profile geometry renders at 1:1 scale

#### Scenario: Noncanonical viewport is used
- **WHEN** a scene browser viewport has a different size or aspect ratio
- **THEN** the entire fixed profile remains visible without clipping or distortion
- **AND** unused viewport space remains transparent

### Requirement: Production Overlay Failures Render No Diagnostic Content
The production overlay SHALL fail closed with an empty transparent rendering tree when transport or internal rendering fails.

#### Scenario: Transport fails on a live route
- **WHEN** the live overlay cannot connect or receives an internal failure
- **THEN** no error message, reference, stack detail, or hidden diagnostic text is rendered in the overlay DOM
- **AND** operator diagnostics remain available through management or logs

### Requirement: Management Test Audio Can Be Activated In Place
Ordinary browser outputs SHALL apply the same transparent failure policy to manually submitted and subscribed events. They SHALL NOT expose an audio activation prompt or retain failed audio for an automatic later retry merely because event provenance is manual. Management SHALL explain required OBS/browser audio setup and allow an explicit new manual submission after correction. Local editor previews SHALL retain their own explicit audio activation controls without becoming a separate event output.

#### Scenario: Browser blocks manual-event audio
- **WHEN** a manually submitted event reaches ordinary output and audio playback requires user activation
- **THEN** that failed playback follows the existing transparent failure/report contract and renders no operator control on stream
- **AND** management reports the setup correction and an explicit new submission is required to play again

#### Scenario: Browser blocks subscribed-event audio
- **WHEN** subscribed event audio is rejected for the same reason
- **THEN** identical failure handling applies without an on-stream prompt or retained auto-retry

#### Scenario: Editor preview needs activation
- **WHEN** the operator enables audio in a local editor preview
- **THEN** the preview's explicit gesture may activate its local playback without publishing a bus event or sending device audio

### Requirement: Overlay Playback Failures Retain Stage And Cause Off Stream
The browser-source overlay SHALL report a bounded structured exception, stable reference and exact playback stage through its authenticated connection before failed content is removed, while rendering no diagnostic content on stream. The server SHALL derive connection identity and target profile from the authorized registered client. Structured exception detail SHALL be available only in Raw logs and debug exports.

#### Scenario: Timed video preparation fails
- **WHEN** video source loading, metadata readiness, seeking or decoding fails during timed preparation
- **THEN** Raw logs identify the source-load, metadata, seek or decode stage and retain the redacted original cause
- **AND** the overlay remains transparent

#### Scenario: Browser rejects playback
- **WHEN** `play()` rejects during ordinary browser-output playback
- **THEN** Raw logs identify the play stage and retain the redacted rejection
- **AND** no stack, reference or diagnostic text is rendered in the production overlay DOM

#### Scenario: Overlay submits untrusted route identity
- **WHEN** a failure payload attempts to supply client or target-profile identity
- **THEN** the server ignores that identity and uses the authorized connection registration

#### Scenario: Failure payload is malformed or oversized
- **WHEN** an overlay submits exception data outside the strict schema or size bounds
- **THEN** the server rejects it without persisting attacker-controlled unbounded content

### Requirement: Overlay Navigations Survive A Local Service Outage
After an ordinary browser-source overlay has loaded successfully once, the browser SHALL keep a service worker scoped to `/overlay/`. When a later navigation under `/overlay/modules/` fails at the network level, the worker SHALL answer with a stored, transparent, key-free fallback page. That page SHALL contain no script and no visible content, and SHALL reload itself every 2 seconds until the navigation reaches Stream Jams again.

The worker SHALL forward every navigation to the network first and SHALL pass any HTTP response through unchanged. It SHALL store only the fallback page, never a response for a keyed route. It SHALL NOT handle requests outside `/overlay/modules/` or requests that are not navigations.

#### Scenario: OBS starts before Stream Jams
- **WHEN** a browser source that loaded successfully before navigates while Stream Jams is not listening
- **THEN** the source shows the transparent fallback page instead of a browser error page
- **AND** once Stream Jams is listening, the next automatic reload shows the overlay again without operator action

#### Scenario: Stream Jams answers with an HTTP error
- **WHEN** an overlay navigation receives an HTTP response such as the transparent 401 key rejection
- **THEN** the worker returns that response unchanged and does not substitute the fallback page

#### Scenario: Management pages are unaffected
- **WHEN** a management, operator, API or asset request is made
- **THEN** the overlay worker does not handle it

#### Scenario: Worker is unavailable
- **WHEN** the browser has no service worker support or registration fails
- **THEN** the overlay renders exactly as before and shows no diagnostic content

#### Scenario: Reload bypasses the worker
- **WHEN** OBS reloads a source while ignoring the cache during an outage
- **THEN** the browser error page remains until the source is reloaded again after Stream Jams is listening

### Requirement: Browser Source Composition Lives Outside React
A plain controller SHALL own a browser source's connection, composition, mute state, prepared instructions, playback reports and video mirror handle, and SHALL publish them as one snapshot. The React page SHALL only subscribe to that snapshot and render it. The controller SHALL publish no snapshot, and the page SHALL render an empty transparent root, unless both a composition and a mute state have arrived on the current connection.

#### Scenario: Only one of the two has arrived
- **WHEN** a composition has arrived without a mute state, or a mute state without a composition
- **THEN** the overlay is transparent

#### Scenario: Connection is lost
- **WHEN** the client reports a closed connection or an error
- **THEN** the overlay goes transparent at once and forgets prepared instructions and queued changes
- **AND** it shows content again only after a new composition and mute state arrive

#### Scenario: Page is remounted
- **WHEN** React unmounts and remounts the page, as StrictMode does in development
- **THEN** the first connection is closed before the second opens
- **AND** messages on the second connection are shown

### Requirement: Early Overlay Changes Are Queued Within A Limit
Playback, prepare and stop messages that arrive before a connection's first composition SHALL be queued and applied to that composition in order. The queue SHALL hold at most 100 changes. When it overflows, the overlay SHALL close its connection and stay transparent.

#### Scenario: Changes arrive before the composition
- **WHEN** a stop and a playback message arrive before the first composition
- **THEN** the stopped instruction in that composition is not shown and the streamed one is

#### Scenario: Queue overflows
- **WHEN** a 101st change arrives before the first composition
- **THEN** the connection is closed and the overlay stays transparent

### Requirement: Streamed Playback Is Shown Once And Survives Snapshots
The overlay SHALL ignore an instruction whose overlay, module, purpose, scope or target profile differs from its own route. It SHALL play each instruction ID once, remembering the last 1,000 across reconnects. A new composition SHALL replace declared state while keeping streamed instructions that are still running in an enabled module of that composition.

#### Scenario: Timer updates while its cue plays
- **WHEN** a new composition arrives while a streamed instruction is playing in a module the composition still enables
- **THEN** the new declared state is shown and the streamed instruction continues with its timing unchanged

#### Scenario: Instruction is repeated
- **WHEN** an instruction ID that was already played or is playing arrives again, including after a reconnect
- **THEN** it is ignored

#### Scenario: Prepared instruction starts
- **WHEN** a start message arrives for a prepared instruction
- **THEN** the instruction takes its timing from that message and is no longer preparing
- **AND** a second start, or a start for an instruction that was never prepared, changes nothing

