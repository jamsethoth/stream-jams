# Tasks

## 1. Pin Current Behaviour

- [x] 1.1 Test consumer names, order, outcomes, failure isolation, log entries and shutdown through the composed runtime, on the old code.
- [x] 1.2 Test what happens when a module's error report fails, on the old code.

## 2. Split

- [x] 2.1 Move the Alerts consumer to the Alerts module.
- [x] 2.2 Give Screen Effects and Timers their own consumers with their own tests.
- [x] 2.3 Register all three directly in runtime composition and delete `EventPipeline`.
- [x] 2.4 Update `docs/engineering/event-bus-consumers.md`.

## 3. Verify

- [ ] 3.1 Run lint, typecheck, the full Vitest suite, the build with the bundle check, the Storybook gates and Playwright.
- [ ] 3.2 On a dev instance, send one event that reaches Alerts, a Timer and a Screen Effect, and compare its Diagnostics entries with main.
