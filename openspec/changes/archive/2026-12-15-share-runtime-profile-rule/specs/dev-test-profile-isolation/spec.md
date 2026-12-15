## MODIFIED Requirements

### Requirement: Dev And Test Refuse Production Resources
In the `dev` and `test` profiles the system SHALL refuse to start, before opening SQLite, the credential store or a listener, when any of these holds:
- a resolved config, data, asset, backup or log path is inside the production root `~/.stream-jams` (compared case-insensitively on Windows after resolving links);
- the configured port is 39187;
- the credential prefix is `stream-jams`;
- the Electron user data directory is, or is inside, the production profile (compared the same way, after resolving links);
- the data directory holds a profile marker that says `production`.

The server, the desktop host and the test guard SHALL take the production locations, the containment comparison and the test credential prefix from one shared module.

#### Scenario: Dev pointed at production data
- **WHEN** a `dev` config sets `storage.dataDirectory` to `~/.stream-jams/data`
- **THEN** startup fails, names the production path, and the production database is not opened

#### Scenario: Dev on the production port
- **WHEN** a `dev` config sets `server.port` to 39187
- **THEN** startup fails before binding, whether or not production is running

#### Scenario: Path differs only by case or a junction
- **WHEN** a `test` data directory resolves to the production data directory through different letter case or a directory junction
- **THEN** startup fails as if the production path had been given directly

#### Scenario: Electron profile reached through a junction
- **WHEN** the `dev` desktop's Electron user data directory, or a folder on its path, is a junction or symlink to the production Electron profile
- **THEN** the desktop host refuses to start, naming the production Electron profile
