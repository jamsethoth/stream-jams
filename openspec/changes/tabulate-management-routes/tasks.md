# Tasks

## 1. Table

- [x] 1.1 Add `management-route-table.tsx`: per-route params, the discriminated `ManagementRoute`, and one typed entry per route with its lazy page.
- [x] 1.2 Rewrite `management-route.ts` parsing, building and definitions over the table.
- [x] 1.3 Reduce `ManagementApp` to the shell and navigation; narrow navigation links to routes that need no path param.

## 2. Tests

- [x] 2.1 Canonical URLs for every route parse to the expected route and rebuild to the same URL; a new route fails typecheck until it is listed.
- [x] 2.2 Malformed, incomplete and unknown paths, ignored params, and invalid route states rejected at compile time.
- [x] 2.3 Existing routing and `ManagementApp` tests pass unchanged.
- [x] 2.4 One-off comparison with the previous parser and builder over generated URLs: same routes, URLs and definitions.
- [x] 2.5 The production shell test expects the Home chunk beside the shell's chunks, still as an exact set.

## 3. Verification

- [x] 3.1 Lint, typecheck, the web Vitest suite, and the build with the route bundle check.
- [x] 3.2 Storybook gates and the Playwright navigation specs.
- [x] 3.3 Live check on the dev instance with a throwaway home: every management section by navigation, and one deep link opened directly.
- [x] 3.4 Raise the Operator bundle budget from 192 to 194 KiB gzip (main 189.35, this change 191.99) and the overlay budget from 151.75 to 153 KiB (main 151.38, this change 151.68); maintainer approved.
