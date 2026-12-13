# Stream Jams MVP Runbook

This runbook covers the local application and its implemented post-MVP additions. See [Data overlays](data-overlays.md) for shared counters, goals, freeform canvases and Operator controls, and the [documentation map](README.md) for current specifications and historical verification boundaries.

## Startup

1. Install dependencies with `corepack pnpm install --frozen-lockfile`.
2. Start the local runtime app with `STREAM_JAMS_PROFILE=production corepack pnpm start:local` (PowerShell: `$env:STREAM_JAMS_PROFILE="production"` first). On a PC that also runs development, use the dev profile below instead.
3. Open the management UI at `http://127.0.0.1:39187/manage`.
4. Keep Stream Jams on localhost. Management sessions and overlay keys are designed for local operation.

`start:local` builds the Vite web bundle first, then starts the Fastify service that serves `/manage`, overlay shell routes, HTTP APIs, static web assets, and overlay WebSocket endpoints from the same local origin.

For fast frontend iteration, use `corepack pnpm dev:isolated`. That path may run Vite for hot reload and is not the production-style local runtime that streamers should use for browser-source overlays.

### Development and test profiles

`STREAM_JAMS_PROFILE` selects `production` (the default when unset, used by the installed app), `dev` or `test`. Bare `corepack pnpm dev` and `corepack pnpm start:local` refuse to start without it, so they can never quietly use the production data, credentials and port. See the [isolation evaluation](engineering/dev-environment-isolation.md) for the reasons.

- **Dev:** set `STREAM_JAMS_HOME` to an absolute folder (for example `C:\StreamJamsDev\home`) and run `corepack pnpm dev:isolated` or `corepack pnpm start:dev`. Everything lives under that folder: config, data, assets, backups and logs. The dev profile uses port 39287, credential names starting `stream-jams-dev:`, starts muted, and can run beside the installed app. Its desktop app is "Stream Jams Dev": it has its own Electron profile (`%APPDATA%\Stream Jams Dev`), lock, taskbar identity and an orange-badged tray icon labelled "Stream Jams (Dev)".
- **Test:** every Vitest and Playwright run puts itself in the test profile with a temporary home and a run-scoped credential prefix (`stream-jams-test-<runId>`), and removes those credentials when it finishes. Desktop specs build their environment with `isolatedDesktopEnvironment` (`tests/desktop/desktop-environment.ts`); `scripts/desktop-isolation-check.test.mjs` fails a spec that launches the app any other way.
- **Refusals:** dev and test stop at startup, before opening the database, credentials or a port, when a path is inside `~/.stream-jams`, the port is 39187, the credential prefix is `stream-jams`, the Electron profile is the installed app's, or the data folder's `profile.json` marker says `production`. Production refuses a data folder marked `dev` or `test`.
- **Twitch:** list the production Twitch account ID in `STREAM_JAMS_PROTECTED_TWITCH_ACCOUNT_IDS` (comma-separated). Dev and test then refuse to connect it, so use a separate Twitch test account.
- **Desktop overlay:** dev offers only the dev display. By default that is any display whose label contains "Parsec"; set `STREAM_JAMS_DEV_DISPLAY_LABEL` to change it. With no match, the dev desktop overlay cannot be enabled. Test runs use every display, because overlay tests need one. On the streaming PC, set `STREAM_JAMS_DEV_DISPLAY_LABEL` before running desktop tests to keep their topmost overlay windows off the captured monitors.
- **Dev OBS:** `corepack pnpm dev:obs:setup` builds or refreshes the portable dev OBS at `C:\StreamJamsDev\obs` from the installed OBS and the production OBS settings, which it only reads. Close the dev OBS first; production OBS may stay open.
  - It copies: the program files, the Plugin Manager list (with the Stream Deck plugin disabled), the window and dock layout, profile settings, Aitum layout and canvases, and every scene collection.
  - It never copies: stream services or keys, Aitum outputs, hotkeys, browser cookies, or production's `[Locations]`.
  - In the copies, it disables cameras, DroidCam and game capture; removes Desktop Audio and Mic/Aux; routes browser-source audio into OBS with monitoring off; and drops the timer, scene-switcher, script and caption modules.
  - Stream Jams browser sources are pointed at the dev runtime (`--stream-jams`, default `http://127.0.0.1:39287`). The script reuses each dev output's URL and creates a key only where the dev runtime has none; production Stream Jams is never contacted.
  - If the dev runtime is not running, sources get a `REPLACE_WITH_DEV_KEY` placeholder. Start the dev runtime, then run `corepack pnpm dev:obs:sources` to fill in the dev URLs, for example after resetting the dev data. Re-running setup replaces the dev collections with fresh copies of production, but keeps the WebSocket password and instance marker.
- **OBS:** automated obs-websocket clients must use `connectGuardedObs` from `packages/test-support`. It accepts only the portable dev OBS: `STREAM_JAMS_DEV_OBS_ROOT` (default `C:\StreamJamsDev\obs`) on `STREAM_JAMS_DEV_OBS_PORT` (default 4456), with profile and scene collection `StreamJamsDev` and a matching `stream-jams-dev-obs.json` marker. It also blocks streaming, recording, the virtual camera and capture inputs.

## Windows desktop startup and tray

The approved desktop follow-on adds a Windows x64 Electron host around the same local runtime. Build its unsigned runnable folder with `corepack pnpm desktop:package`, then launch `apps/desktop/out/Stream Jams-win32-x64/Stream Jams.exe`. Keep the entire folder together; the executable depends on its sibling resources. On Windows, `corepack pnpm desktop:installer` then builds the unsigned setup wizard `apps/desktop/out/installer/StreamJamsSetup.exe` from that folder with electron-builder (NSIS). Neither is signed, so Windows may warn about an unsigned application.

### Download a portable CI build

The automatic `windows-desktop-package` job publishes a Windows x64 folder after successful packaging for pull requests, `main` pushes, and manual CI runs. Artifact names identify the platform, ref, and commit without an `untested` suffix. Their summaries and `BUILD-STATUS.txt` notice explain that they are built but not desktop-test-verified. Failed or cancelled packaging jobs do not publish runnable artifacts. The separate `windows-desktop` test job runs after successful packaging on every CI run; it downloads and tests the exact published package without gating artifact availability. Desktop test failures fail CI. Physical `@hardware` tests remain excluded from this suite. Local `pnpm test:desktop` remains available. The artifact is an authenticated, short-lived convenience build rather than an installer or permanent release.

1. In GitHub, open **Actions → CI** and select the intended run with a successful `windows-desktop-package` job. Only a build whose ref is `main` represents `main`; PR builds use GitHub's synthetic merge ref and commit. Desktop tests run automatically after packaging; **Run workflow** also runs them on the selected ref.
2. Open the `windows-desktop-package` job summary. Confirm the artifact name contains `stream-jams-windows-x64`, the intended ref, and the full commit SHA. Check the separate `windows-desktop` result if you need runtime-test evidence; the artifact alone is not proof of passing desktop tests.
3. Download the linked authenticated artifact before its 30-day retention expires. Compare the downloaded ZIP's SHA-256 from `Get-FileHash -Algorithm SHA256 <downloaded-zip>` with the digest in the job summary.
4. Quit any running Stream Jams instance through the tray and wait for it to exit. Extract every file into a new application folder; do not launch `Stream Jams.exe` from inside the ZIP or copy the executable without its sibling files.
5. Launch `Stream Jams.exe` from the extracted folder. After confirming the new build opens, replace or remove the previous application folder as desired.

The artifact is unsigned, so Windows may display a warning. It contains portable application files only: configuration, databases, assets, and backups remain in the user's `.stream-jams` profile, while credentials remain in the operating-system keyring. Artifact replacement does not move or reset that persistent state. Downloads require GitHub authentication and are not a stable `latest` URL.

Local implementation evidence and the remaining hosted Actions acceptance gap are recorded in [portable Windows desktop artifact verification](verification/portable-windows-desktop-artifact.md).

### Install with the unsigned installer

The same job also publishes `StreamJamsSetup.exe` as an artifact named `stream-jams-windows-x64-installer-<ref>-<commit>`, with its own digest in the job summary. The separate `windows-desktop` job installs, launches and uninstalls that exact installer on its disposable runner profile.

1. Download the installer artifact, check its SHA-256 against the job summary, and extract `StreamJamsSetup.exe`.
2. Run it. Because it is unsigned, SmartScreen shows "Windows protected your PC" and the publisher is unknown: choose **More info**, then **Run anyway** only for a build you downloaded from this repository's CI.
3. The setup wizard asks who to install for. **Only for me** is preselected and needs no administrator rights; **Anyone who uses this computer** asks for administrator approval and installs under Program Files.
4. Choose the folder, or keep the default `%LocalAppData%\Programs\Stream Jams` for a per-user install. Setup adds Desktop and Start menu shortcuts and a Settings → Apps entry. Its finish page can start Stream Jams with your existing profile.
5. To install a newer build, quit Stream Jams from the tray and run the newer Setup; it replaces the installed files in place. There is no automatic update yet.
6. To uninstall, quit Stream Jams from the tray first, then remove it from **Settings → Apps**. Uninstalling stops a running copy without the normal quit flow and removes the installation folder. The `.stream-jams` profile, Electron settings and keyring credentials are kept; delete them yourself only if you want a clean reset.

If you installed the earlier one-click build, which used `%LocalAppData%\StreamJams`, uninstall it from **Settings → Apps** before running the new Setup.

Run `corepack pnpm test:desktop` with `STREAM_JAMS_INSTALLER_TEST=1` only on a Windows account where installing and uninstalling Stream Jams is acceptable. The installer test installs silently into a temporary folder for the current user and refuses to run while Stream Jams is already listed in Settings → Apps.

The desktop main process owns one utility-process service, a sandboxed management window, and a tray icon. The service still owns Fastify, SQLite, provider connections, and configuration. The default loopback address, `.stream-jams` data profile, `STREAM_JAMS_CONFIG_PATH` override, and OS keyring adapter are unchanged. Quit any existing CLI service before using desktop with the same profile. An occupied port produces an actionable failure; desktop never kills that listener or chooses another port automatically.

- By default, the window's X hides management to the tray. The service, overlays, and unsaved editor draft stay alive.
- Tray **Open** restores management. **Mute/Unmute** uses the same persisted playback safety state as the Operator Console.
- Tray **Quit** stops the owned service. Unsaved management changes require Save and leave, Discard, or Cancel first.
- In Settings, disable **Close window to tray** and save to make X perform a full Quit. This preference also participates in backup restore and rollback.
- GPU acceleration is on by default. If Stream Jams keeps running after Quit (seen on Windows 25H2 when the GPU process does not exit), clear **Use GPU acceleration** in Settings and save. The desktop app reads this choice before it starts, so it takes effect at the next launch. It is saved with the other settings and mirrored to `gpu-preference.json` in the Electron profile; a missing or damaged file means on.
- If management crashes, native Quit warns that unsaved edits cannot be recovered. Startup has a 20-second deadline; graceful shutdown has 10 seconds before terminating only the owned worker.
- A second launch with the same Electron profile focuses the existing instance. `STREAM_JAMS_DESKTOP_USER_DATA_PATH` accepts an absolute path for isolated testing; it does not change the application data directory or make concurrent use of one data profile safe. In the dev and test profiles it may not point at the installed app's profile.

Run `corepack pnpm test:desktop` on Windows after packaging. Tests copy the folder outside the checkout and run each launch in the test profile: temporary home, config, data and Electron profile, plus a run-scoped credential prefix that is removed after the run. They must not use live provider accounts or live overlay URLs. The ordinary desktop suite excludes tests tagged `@hardware`.

Run the audible hardware suite only after receiving explicit approval for the two physical outputs. Set `STREAM_JAMS_AUDIO_TEST=1`, set `STREAM_JAMS_AUDIO_TEST_OUTPUTS` to two exact device labels separated by `|`, and set `STREAM_JAMS_AUDIO_DENY_OUTPUTS` to the stream audio devices it must never use (`|`-separated, matched case-insensitively). Then run `corepack pnpm test:desktop:hardware`. The suite refuses to run without a deny list, and refuses any output that matches it. The hardware suite plays brief tones independently, together, and again after restarting the packaged application. See [desktop verification](verification/windows-desktop-tray-runtime.md) for actual results and remaining interactive checks.

Signing, durable release publication, updates, startup-at-login, a Windows service, non-Windows desktop delivery, and a `safeStorage` migration remain deferred under BL-030. The dependent alert-audio-routing change adds the controls below; the tray host alone does not add routing.

## Alert audio outputs

In the desktop app, open **Settings → Audio outputs**. Give each output a stable name, choose an explicit output device, then select **Create output** or **Save output**. Choosing a device does not play sound. **Test** is an explicit one-second sound and respects global mute. No microphone permission or additional OBS browser source is required. CLI-only operation preserves these routes but cannot play device audio.

Open an alert, select its **Alert** inspector tab, and choose **Audio outputs**. These are alert-wide selections: every visible explicit audio layer and enabled video soundtrack uses the same destinations while retaining its own volume. The selections participate in Undo, Redo, Revert and Save. An active alert's output changes require confirmation and apply to future playback starts; they do not redirect a sound already playing.

Alert duration defaults to **Match longest media** for newly created content. It follows the longest visible local audio or video layer, falls back to 5 seconds when no readable duration is available, and caps playback at 2 minutes. Choose **Custom** to enter a fixed duration. Existing alerts remain Custom until changed. Audio layers and enabled video soundtracks each have independent **Fade in** and **Fade out** controls; enabling either starts at 500 milliseconds and exposes its exact duration. Preview, Browser Source and named-device playback use the same linear fade timing. TTS is not faded.

| Explicit audio selection | Result |
| --- | --- |
| Browser Source only | Existing browser-source audio, with no direct device copy |
| Named device outputs only | Direct desktop playback on those devices, without browser-source explicit audio |
| Browser Source and named outputs | Both paths receive explicit audio |
| No outputs | Explicit audio is intentionally silent |

TTS is independent: browser speech and Speaker.bot retain their existing routing and safety rules. Disabling Browser Source **explicit audio** does not guarantee a silent browser source when TTS is configured. Every visual video element remains internally muted. Select a video layer to control **Play embedded audio** and its independent volume; when enabled, the same local WebM or MP4 asset is played as a separate routed soundtrack. Legacy videos default off and remain silent until explicitly enabled and saved; newly added videos default on. A separate audio layer can play at the same time and does not change this toggle. Trackless videos remain silent, and the app does not extract or transcode media. The separate [Videos](videos.md) module is unaffected.

**Preview** stays local to management and only plays local audio/TTS when explicitly selected. It never invokes the configured device routes. **Send test** uses the selected draft and sample; the inventory Test action uses the saved document and its first built-in sample. One enabled and reviewed saved profile sends immediately from inventory; multiple eligible saved profiles require a choice. Browser and desktop availability are evaluated during delivery rather than while building that choice. Device-only audio does not require an enabled, reviewed or connected visual profile. The Event inspector also offers an explicit no-browser test option and separate Send audio/Send TTS toggles. Unavailable visual destinations are never enabled or rendered to make a test succeed. Results identify available and skipped destinations plus a Diagnostics reference.

Routes never fall back to the default/communications device, another route, or Browser Source. Missing and unbound selections remain saved. Reconnect the original device or explicitly rebind the route in Settings. A returning device with a different ID needs rebinding even if its label is unchanged. A referenced route cannot be deleted until its listed alerts stop using it. Status refreshes within five seconds while the page is visible; failed refreshes retain a clearly marked last-known snapshot. If bounded automatic player recovery is exhausted, use **Retry audio player**. Recovery only affects future playback; interrupted audio is not replayed automatically. Routed soundtrack transport is limited to 25 MiB per asset and 100 MiB per playback batch; an over-limit or changed asset fails its audio destination without cancelling a healthy visual recipient.

Global mute covers browser and device explicit audio. Skip stops current device work before the next item starts; Pause and Do Not Disturb retain their queue-advancement semantics. Closing to tray keeps the player alive. Full Quit stops the owned player and service. Audio failure diagnostics name routes, include a reference, and link directly to **Settings → Audio outputs**, without exposing local hardware bindings on overlays.

OBS Desktop Audio and monitoring can independently capture a nominally private endpoint. Verify OBS capture/monitor settings before treating any route as private. Combined browser/device paths can differ in latency or create duplicate capture if OBS also captures the device. Stream Jams does not change OBS, Wave Link or Windows mixer settings for you.

Portable backups retain route IDs/names and alert assignments but clear local device IDs and labels. Restore names every route needing setup and requires explicit rebinding; older unsupported archive schemas and orphaned assignments are rejected. Internal failed-restore rollback preserves the destination's exact prior bindings. Stop intake and wait for playback, route tests and queued work to finish before restore.

Schema migration `019-audio-output-routes.ts` adds `audio_output_routes` with stable `id`, unique case-insensitive `name`, and paired nullable `device_id`/`device_label`. Alert-wide selections live in validated editor-document JSON and are checked transactionally against route references. The backup table map explicitly projects local binding columns to NULL; operational rollback captures the unprojected rows. See [routing acceptance evidence](verification/alert-audio-routing-authoring-acceptance.md) for automated results and the remaining physical-device/OBS gate.

## Shared overlay surfaces (Windows follow-on)

The shared-surface implementation has completed scoped Windows, native desktop, OBS, audio-routing, input, display, background, and shutdown acceptance; see [shared-surface verification](verification/shared-desktop-overlay.md) and [integrated manual validation](verification/routed-video-audio-manual-validation.md). It is the reusable foundation, not the Screen Effects module.

In the Windows app, open **Settings → Overlay surfaces**. Select an explicit desktop display, enable desktop output, enable the **alerts** layer, then save **Desktop overlay**. Desktop defaults disabled/unbound and newly discovered module rows default hidden. Only the active set's enabled, reviewed Landscape Alerts are eligible; no OBS browser source is required for desktop visuals. Selection/editing alone never plays content.

Each surface has independent drafts, visibility and topmost-first ordering. Use Up/Down and explicitly save that surface; module-specific browser sources keep their existing behavior. Hiding visuals does not change independently selected audio. Desktop content uniformly fits its Landscape canvas without stretching. Exclusive fullscreen may cover the overlay; use borderless/windowed mode. No graphics injection or driver is used.

Disconnecting the selected display clears its desktop content without moving it elsewhere or replaying on reconnection. Choose and save another display explicitly to rebind. **Retry desktop output** uses saved settings and restores future playback only. Closing management to the tray does not stop the surface; normal Quit clears it. CLI operation cannot provide a native desktop surface, but unified-browser layer settings remain editable. Portable backups preserve layers/opacity while resetting desktop enablement and display binding.

## Timers

Open **Modules → Timers** to create reusable countdowns, select optional icon/start/end assets, choose Browser Source and named-device cue outputs, and configure the Landscape and Vertical stack regions. Use the page or `/operator` to start, pause, resume, stop, or restart a definition. Only one run per definition is active; saved edits apply to the next start or restart. Current runs do not survive an application restart.

For a Stream Deck or another local HTTP client, create a one-time-visible Timer automation credential on that page and configure the allowlisted loopback routes. Rotation invalidates the previous bearer and revocation disables it. Never expose the raw value in a URL, screenshot, log, backup, or shared profile. Portable backups include definitions/layout/routes but exclude active runs and automation access, so create a new credential after restore. See [Timers](timers.md) for exact routes, security rules, audio-duplication guidance, and current non-goals.

## Screen Effects

Open **Modules → Screen Effects**, expand a set, and choose **New effect** to create a definition. Exactly one set is live: only its enabled effects respond to automatic triggers. Existing effects migrate into the active **Default** set. Create or duplicate sets to prepare inactive alternatives, then explicitly **Activate set** to switch; already queued effects retain their saved playback. The active set cannot be deleted. Expand an effect to see its variants, then select a variant to open it in the editor. A new effect starts disabled and selecting media never plays it. Choose one local image, GIF or video and/or one local sound, then select visual and audio destinations explicitly. New variants default to **Match longest media**: the longest local video or separate sound sets the duration, with a 10-second fallback and a 2-minute cap. Choose **Custom** for a fixed duration. Existing variants remain Custom until changed. Video soundtrack and separate sound can both be enabled with independent volumes and independent fade-in/fade-out controls; they share the variant's Browser Source and named-device selections. An audio-only effect is valid when at least one explicit audio destination is usable.

Add one or more trusted triggers. A stream event trigger plays the effect for an event type such as raid or cheer from any active event source, optionally limited to Twitch or Streamer.bot and to typed conditions such as raid viewers at least 10; it uses the same conditions as alert rules. Twitch channel-point bindings use stable broadcaster and reward IDs. Streamer.bot bindings use an exact source/type already selected under **Event sources**; saving an effect does not change subscriptions or switch the active provider. Save the definition, return to the inventory and explicitly enable it. **Preview** plays the selected draft variant locally with its layout, duration and sound. Use **Play preview**, **Stop preview**, and **Mute preview**; preview never sends to live output routes. **Test saved…** requires a saved, enabled, unchanged definition, lists the destinations it will affect, and sends the exact selected variant only after confirmation. Screen Effects has no animation controls; Alert-layer animation remains separate.

Every enabled variant participates in one weighted pool. Use **New variant** for a blank disabled variant or **Copy variant** to clone the selection. **Remove variant** changes only the draft after confirmation and supports Undo; the last variant and the only enabled variant cannot be removed. Save persists removal. Queue priority orders waiting effects without interrupting the current effect. Per-effect cooldown is owned by the triggering event; the optional module cooldown remains available.

For OBS, copy the single ordinary Screen Effects Browser Source from its inventory setup panel. For the Windows overlay, open **Settings → Overlay surfaces**, show `screen-effects` on the explicitly bound desktop surface, place it in the desired topmost-first order, and save. Visual membership is independent from Browser Source or named-device audio; avoid duplicate ordinary browser sources with audio enabled unless duplicate audio is intentional.

Use `/operator` during a stream. Alerts and Screen Effects may appear under **Now playing** simultaneously. Pending and recent rows identify their owning module, and skip, remove, replay, clear and module-pause actions affect only that owner. Global Pause, Mute and Do Not Disturb remain shared. Definitions and safety settings survive restart, but current, pending and recent occurrences do not replay.

Missing displays, browser recipients, assets or audio routes fail closed without choosing a replacement output. Portable restore preserves definitions but disables them and clears local hardware bindings for review. Marketplace content, remote media, arbitrary code, cloud/LAN delivery, cross-platform desktop output and exclusive-full-screen injection remain outside this module.

The ordinary automated suite uses isolated profiles and silent media. Physical acceptance is deliberately separate: build the packaged app, use neutral local media, configure an OBS Screen Effects source and an explicit desktop display, bind only the approved named audio routes, and observe independent OBS/desktop/audio behavior. Run the existing `test:desktop:hardware` audio capability suite only after approving its two exact device labels as described above. Record physical observations, an unavailable-monitor check and bounded tray Quit in [Screen Effects verification](verification/screen-effects.md); do not treat automated private-renderer playback as physical approval.

## Management Security

Management API access uses a local management session plus browser-origin protections. The management session bootstrap response includes a bearer session id and a session-bound CSRF token. The management UI sends the bearer token on management API requests and sends `X-Stream-Jams-CSRF` on state-changing `POST`, `PUT`, `PATCH`, and `DELETE` requests.

Production-style runtime startup allows browser management requests only from the configured local app origin. Development and test origins must be listed explicitly with the comma-separated `STREAM_JAMS_DEV_ORIGINS` environment variable. Requests without an `Origin` header, or with a `null` origin, do not receive permissive CORS headers and still need valid management authorization plus CSRF proof for mutations. Unknown explicit origins are rejected.

Overlay HTTP routes and overlay WebSocket routes are not management APIs. OBS/browser-source overlays continue to use scoped overlay route keys and do not need management bearer or CSRF credentials.

## Validation

Run `corepack pnpm test` before PRs. This includes unit coverage and the production-entrypoint smoke coverage that composes the local runtime through the same factory as the CLI entrypoint, then validates the Fastify-served management shell, overlay shells, static assets, overlay WebSocket registration, and representative management APIs without starting Vite or Playwright.

Run `corepack pnpm test:e2e` for browser-visible management and overlay workflows when the local Playwright browser setup is available. Run `corepack pnpm lint`, `corepack pnpm typecheck`, and `corepack pnpm build` before opening a PR.

## Overlay Module Config

The Alerts module is enabled by default on a fresh database. Changes to module enablement and canvas size are persisted in SQLite and survive local runtime restarts over the same data directory.

The management API exposes schema-validated module configuration at `/overlay-modules/:moduleId/config`. The current management UI uses the dedicated Alert and Screen Effect workflows; it does not render a generic module canvas-configuration wizard. Alert sets, rules, variants, and media are saved through their own authoring APIs.

## Runtime Logs

The runtime writes structured JSONL log files under the app data `logs` directory. Log files roll over hourly with names like `runtime-YYYYMMDDHH.jsonl`, use `INFO` level and 48-hour retention by default, and are redacted before persistence.

Runtime logs are intended for local troubleshooting of provider activity, management security decisions, playback transitions, diagnostics exports, and operational errors. Log metadata is allowlisted per event; raw provider payloads and raw provider HTTP error bodies are not persisted. OAuth tokens, overlay route keys, authorization headers, credential references, and sensitive URLs are redacted.

## Dependency Updates

Dependabot version updates are configured in `.github/dependabot.yml`. Weekly npm minor and patch updates are grouped by production or development dependency type, while npm major updates are opened individually for focused migration review. GitHub Actions updates remain grouped weekly. Review Dependabot PRs like normal dependency changes: read the changelog or release notes for behavior changes, let CI run, and keep lockfile changes scoped to the update PR.

CI workflow defaults remain least-privilege. Normal validation workflows use read-only repository contents permissions, and jobs that need additional permissions declare them at the job level.

## Port Changes

1. Open `Settings` in the management UI.
2. Change the `Port` field to an available localhost port between `1` and `65535`.
3. Select `Save server settings`.
4. Restart the local server so the process binds to the saved port.
5. Reopen the management UI with the new port.

Invalid ports are rejected by the browser before save. Ports that pass browser validation but are unavailable are rejected by the server and should be replaced with an open localhost port.

## Overlay URLs

1. Open `Overlays` in the management UI.
2. Copy the needed output URL.
3. Add the URL as a browser source in OBS or the local streaming tool.
4. Use live URLs for production overlay output and test URLs only for preview/test output.

After a browser source has loaded once, it survives Stream Jams being closed. If OBS starts first, or a source set to shut down when not visible is shown while Stream Jams is closed, the source stays transparent and shows the overlay again within a few seconds of Stream Jams starting. OBS's **Refresh** button and **Refresh browser when scene becomes active** bypass this. A source refreshed while Stream Jams is closed stays blank until it is refreshed again after Stream Jams starts. A newly added source must load once while Stream Jams is running.

Overlay route keys are secrets. Do not paste them into chat, logs, screenshots, or public issue text. If a key is exposed, revoke it and copy a fresh URL from the management UI.

## Twitch Connection

1. Open `Event sources`, choose `Add event source`, select Twitch, and continue.
2. Select `Connect Twitch`. Stream Jams opens Twitch and displays a short code in the wizard.
3. Enter the displayed code in Twitch. Use `Open Twitch` if the browser window was blocked or closed.
4. Return to the wizard and wait for the connected Twitch account to appear.
5. Select `Test connection` to validate both the Twitch account and EventSub intake, then review and register the event source.

This ordinary setup flow needs no `TWITCH_CLIENT_SECRET`, client-secret setup, or OAuth callback URL. `TWITCH_CLIENT_ID` is optional only for local development or fork overrides.

Twitch access and refresh tokens are stored through the OS credential store in both normal development and production-style local startup. Stream Jams uses Windows Credential Manager on Windows, macOS Keychain on macOS, and Linux Secret Service/libsecret on Linux. Token values are not stored in SQLite, config files, diagnostics exports, browser bundles, overlay URLs, or logs.

The `@napi-rs/keyring` dependency is the Node adapter Stream Jams uses to call those industry-standard OS credential stores. It is not a separate secret store or plaintext persistence backend.

If the OS credential store is unavailable, the local app still starts and unrelated features remain usable. Diagnostics show a `runtime-secret-store` provider error, and Twitch connect, refresh, and token-storage operations fail closed with this message:

```text
Credential store is unavailable. Configure Windows Credential Manager, macOS Keychain, or Linux Secret Service/libsecret before connecting Twitch.
```

On Linux, install and unlock a Secret Service-compatible keyring such as GNOME Keyring or KWallet through the desktop session before connecting Twitch. There is no plaintext fallback for real runtime tokens; in-memory or fake secret stores are only for automated tests.

## Using Twitch and Streamer.bot together

`Event sources` can keep one source of each kind in use, so direct Twitch and Streamer.bot can run together. Activating a source of the same kind replaces the one in use; other kinds keep running. When both deliver the same Twitch event, Stream Jams merges the copies so the event plays once.

Streamer.bot forwards Twitch events by default. To keep direct Twitch as the only Twitch path and use Streamer.bot only for its configured external events, open the Streamer.bot source, clear `Forward Twitch events from Streamer.bot`, and select `Save forwarding`.

## Streamer.bot event alerts

An alert can play for one exact Streamer.bot event that is not a canonical Twitch event. In the alert set, choose `Add alert`, pick `Streamer.bot event`, and enter the exact `Streamer.bot source` and `Streamer.bot event type` (matching is case-sensitive). Only events from that source and type play the alert.

- Templates can use only `{summary}`, `{userName}`, and `{eventType}`. Other placeholders render empty; raw Streamer.bot payload fields never reach the overlay.
- These alerts have no conditions. Rendered-text moderation still applies to the summary and user name.
- Queueing, dedupe, cooldown, and playback outputs work as for other alerts.
- Saving the alert does not change event subscriptions. When no in-use Streamer.bot source subscribes to the selected event, the alert row shows a warning with `Open Event sources`; subscribe the event there.

## Channel point reward alerts

When adding a Channel point redemption alert or opening its Event inspector, Stream Jams loads the custom rewards from the linked Twitch broadcaster account. Use `Refresh rewards` to fetch the current titles, costs, and availability; loading is read-only and does not create, edit, or redeem Twitch rewards. Connection, permission, eligibility, and provider errors remain visible without clearing saved selections.

- `Every custom reward, including future rewards` is catch-all coverage with no saved reward condition.
- `Selected rewards` saves stable reward IDs in one shared alert rule. All selected rewards use that alert's design and variations.
- `Select all currently listed` saves a snapshot of the displayed IDs. Rewards added later are not selected automatically; refresh and select them explicitly.
- Disabled, paused, out-of-stock, and user-input rewards remain selectable. Their current status is guidance, not a change to the saved matching rule.
- A saved ID absent from the current catalog appears as `Unavailable reward` with its ID. It survives refresh failures, deleted rewards, account changes, save, and reload until you explicitly remove it.

Potential-overlap guidance lists other enabled alerts that may also match the selection. It does not block saving or choose a winner: all matching active alerts continue to play, subject to the existing queue behavior. Newly created alerts remain disabled and need review before activation.

In the Event inspector, use a selected reward's `Use as sample` action to update only the current session payload's reward ID and title. Initial reconciliation or a changed selection uses the first selected reward when the current sample is outside the selection. Later manual JSON edits remain yours, so you can inspect both match and no-match explanations. Preview and Send test still target the selected alert and do not claim that an outside sample is eligible for live matching. Session samples do not become built-in samples or persist catalog metadata in the alert.

Backups containing the `oneOf` reward-membership condition restore in this and later compatible Stream Jams builds. Older builds do not understand that condition; there is no lossy downgrade. Existing exact-ID (`equals`) reward conditions remain unchanged unless their reward selection is explicitly edited.

## Speaker.bot Connection

1. In Speaker.bot, open `Settings > WebSocket Server`.
2. Keep the local defaults `127.0.0.1`, port `7680`, and endpoint `/`. Enable `Auto Start`, then start the WebSocket server.
3. In Stream Jams, open `TTS providers`, choose `Add TTS provider`, and select Speaker.bot.
4. Enter the matching host, port, and endpoint, test the connection, then register and activate the provider.
5. On the registered provider, enter the Speaker.bot voice alias to use by default and save the safety settings. Voice aliases are created under `Settings > Voice Aliases` in Speaker.bot.
6. In an alert editor, add or select a TTS layer, enable it, and edit only its message template.

Live alerts send one server-side Speaker.bot `Speak` request before the visual/audio instructions fan out to landscape and vertical overlays. Local editor Preview never calls Speaker.bot. If a live request fails, visual and audio playback continues and Diagnostics records one redacted error with a reference ID.

## Diagnostics Export

1. Open `Diagnostics` in the management UI.
2. Use `Problems`, `Events`, or `Raw logs`, with Search, the view-specific filter, and Sort to inspect the relevant evidence.
3. Select `Refresh` after reproducing the issue and inspect any load warning before treating the view as current.
4. Select `Export support bundle` for the default sanitized download. View filters do not change the export contract.
5. Use `Export with recent logs` only when troubleshooting needs bounded recent runtime log entries.
6. Share only the exported redacted payload when troubleshooting.

The default diagnostics export includes safe log settings, log location metadata, retention metadata, and file window metadata. It does not include runtime log entries. The debug export is a separate CSRF-protected management action and includes only bounded, recent, redacted runtime log entries. Review the exported payload before sending it outside the local machine.

## Local Browser Test Setup

The browser E2E and Storybook jobs use version-matched official Playwright containers configured in `.github/workflows/ci.yml`. On a supported local host, install the matching browser with `corepack pnpm exec playwright install chromium`; on supported Linux hosts, `corepack pnpm exec playwright install --with-deps chromium` also installs system dependencies. The [README](../README.md#playwright-e2e-tests) documents the Docker browser-server alternative.

The following is a historical workaround from the July 2026 Ubuntu 26.04/Playwright 1.60.0 investigation, not a statement about the current host or pinned toolchain. Use it only after confirming missing NSS/NSPR libraries in that environment.

If sudo is available, install the missing system packages:

```sh
sudo apt-get install -y libnspr4 libnss3
```

If sudo is not available, a local extracted package workaround is enough for e2e validation:

```sh
mkdir -p /tmp/playwright-deps/downloads /tmp/playwright-deps/extract
cd /tmp/playwright-deps/downloads
apt-get download libnspr4 libnss3
for package in *.deb; do dpkg-deb -x "$package" /tmp/playwright-deps/extract; done
cd /path/to/stream-jams
env LD_LIBRARY_PATH=/tmp/playwright-deps/extract/usr/lib/x86_64-linux-gnu pnpm test:e2e
```

## Retired sources and hidden legacy credentials

Public test and unified outputs reject access and cannot be issued or copied. Existing profileless Alerts, Music or Timer ordinary credentials retain their exact historical scope during local upgrade, but stay hidden from normal source choices; adding a profile does not widen their authority. Portable backup regenerates only the eight ordinary choices and clears desktop display/follow consent.

To inventory hidden credentials, create a local management session with `POST /auth/management/sessions` and retain its bearer ID and CSRF token only in memory. Authenticated `GET /management/overlay-outputs/legacy-keys` returns `keyId`, `moduleId` and `createdAt`, without raw keys or URLs. Revoke an unwanted row with `DELETE /management/overlay-outputs/keys/<URL-encoded-keyId>`, supplying the session bearer header, `x-stream-jams-csrf` and same-origin `Origin`. Success is204: persistent revocation is authoritative before secret cleanup and closes/rejects the affected connected or racing recipient. Unrelated ordinary credentials remain valid. Cleanup diagnostics are bounded; restart retries durable cleanup without restoring access. Never put credentials in logs or copied support reports.
