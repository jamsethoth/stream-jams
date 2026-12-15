## ADDED Requirements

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
