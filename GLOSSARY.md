# Stream Jams

A local-first streaming overlay app: it turns what happens on stream into Alerts, Screen Effects and other overlay output.

## Language

### Events

**Provider**:
An external app or service that Stream Jams connects to, such as Twitch, Streamer.bot, Speaker.bot or Pear Desktop.
_Avoid_: Ingest provider, integration

**Registration**:
A saved connection to one provider, with its settings and stored secret.

**Event source**:
An active registration that delivers stream events to the event bus. Twitch and Streamer.bot are the event sources; at most one registration of each is active.
_Avoid_: Ingest provider, event provider

**Intake**:
The arrival of one event from an event source, ending in one outcome: accepted, merged, duplicate or rejected.
_Avoid_: Ingestion, ingest

**Live status**:
The state of an event source's connection as shown to the user: Starting, Healthy, Reconnecting or Error. It describes the connection, never individual events.
_Avoid_: Runtime status, health

**Rejected event**:
An event from an event source that failed intake. It is recorded in Diagnostics and is not a connection problem.
_Avoid_: Ingestion failure, degraded

**Event bus**:
The single journaled stream of accepted events, from every active event source and from manual events, that every consumer reads.

**Consumer**:
A module that reacts to events from the event bus, such as Alerts, Screen Effects, Timers or Videos.

**Manual event**:
An event a person submits from management, as a simulation or a targeted send. It enters the event bus directly and is not an event source.
