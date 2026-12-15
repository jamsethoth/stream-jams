## ADDED Requirements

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
