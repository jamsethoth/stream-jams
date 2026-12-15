# Proposal: Management Routes In One Table

## Why

Adding one management module meant hand-wiring it in about eight places: the route id union, `routeDefinitions`, a child-list change, a per-id query branch in the parser, a `lazy` import, a `RouteContent` switch case, and API props passed down three levels. Data overlays (#182) did exactly that. `ManagementRoute` was also one bag of 13 optional fields, so `{ id: "alert-editor" }` without an alert type-checked.

This is candidate 13 of the architecture review of 2026-12-14 (`C:\StreamJamsDev\briefs\architecture-review-2026-12-14-stream-jams.html`, card `c13`), approved by the maintainer on 2026-12-15 as a refactor.

## What Changes

- `apps/web/src/management/routing/management-route-table.tsx` holds one entry per route: label, title, description, path, breadcrumbs, children, query params, loading text and lazy page.
- Each route's params are declared once, in `RouteParams`. `ManagementRoute` is a union discriminated by `id`, so each route carries only its own params and an editor route must name its alert or effect. The entry's type requires a codec for every query param and a matching path param.
- `management-route.ts` keeps `parseManagementRoute`, `formatManagementRoute`, `getManagementRouteDefinition` and `managementPrimaryRoutes`, now written once over the table with no per-route branch.
- `ManagementApp` keeps the shell, navigation and internal-link handling. It passes the APIs to the matched entry as one context object.
- Pages reach the table through `navigation/dirty-navigation`, so a static page import in the table would be a cycle. The table imports every page lazily.

### Visible changes

Home, Alerts, Screen Effects, Alert safety and Diagnostics used to be in the main management bundle. Each is now its own chunk like the other pages, so it briefly shows "Loading …" the first time it opens.

The previous page now unmounts as soon as the user navigates. Before, opening a page whose chunk was still loading left the old page mounted but hidden.

### Operator and overlay bundle budgets

The Operator budget moves from 192 to 194 KiB gzip and the overlay budget from 151.75 to 153 KiB (maintainer approved 2026-12-15). Both routes load the same modules as before, but separate page chunks split shared code into smaller chunks that compress less. Operator measures 189.35 KiB on main and 191.99 KiB here; overlay measures 151.38 KiB on main and 151.68 KiB here.

## Left In Place

- Paths, labels, titles, breadcrumbs, navigation order, deep links and the order of query params in built URLs.
- The bootstrap and management bundle budgets.
