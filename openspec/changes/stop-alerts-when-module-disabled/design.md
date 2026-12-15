## Context

`EffectPlaybackCoordinator.disable()` already stops Screen Effects when that module is saved as disabled, and its admission rechecks the module state. Alerts had neither. Events are refused at the start of delivery while Alerts is disabled, but that check runs before documents and media load.

## Decisions

- **Reuse skip.** `PlaybackCoordinator.disable()` clears the waiting alerts, then skips the current one. Skip already stops browser, desktop and device outputs and waits for local outputs to confirm. Clearing first means skip finds nothing to start.
- **Recheck before queueing.** Events and replays read the module state again just before they are queued. The disabled state is saved before `disable()` runs, so an alert is either refused or cleared.
- **Report a replay as unavailable.** This is the answer Screen Effects gives, and the Operator page already shows it.
- **One helper for both modules.** The two save paths call the same function, so they can't drift apart.

## Risks

- If a local output doesn't confirm that it stopped, the command reports an error although the module is saved as disabled, and the alert stays current until Skip or the switch is retried. Screen Effects and Skip already behave this way.
- Speech already handed to Speaker.bot can't be recalled, and browser speech isn't cancelled on skip (BL-116).
- An editor test sent in the same instant as the switch is checked only when it starts. It could still be queued once.
