# Documentation Map

Use this map to distinguish current behavior, pending work, and historical evidence. Documentation was reconciled against `origin/main` commit `fec768c58a8b27a6921e87ea1ac8d4a346a8c05d` on September 23, 2026; see the [repository audit](audits/2026-09-23-repository-complexity-and-documentation-audit.md) for findings and verification limits.

## Current Sources

| Question | Source |
| --- | --- |
| How do I run or operate the application? | [Runbook](mvp-runbook.md) |
| How do I configure Timers or Stream Deck HTTP actions? | [Timers](timers.md); [implementation verification and remaining manual acceptance](verification/timers.md) |
| How do I configure Music and brand its widget? | [Music provider setup](music-providers.md), [styling surface](music-styling.md), and [dated verification/acceptance](verification/music-widget-module.md) |
| What Music behavior is required? | [Canonical Music source](../openspec/specs/music-source-providers/spec.md) and [widget/output](../openspec/specs/music-widget-overlay/spec.md) capabilities; [scenario trace](verification/music-widget-scenarios.md) records automated and physical evidence |
| How do I queue and play requested videos (Twitch, YouTube, Streamer.bot, rewards, REST)? | [Videos](videos.md); [mirror feasibility check](verification/video-mirror-feasibility.md) |
| How do native integrations pair and control timers/queues? | [Local automation API v1](automation-api.md) |
| How do I create shared counters, goals and canvases? | [Data overlays](data-overlays.md), [implementation plan](superpowers/plans/2026-10-08-data-overlays-implementation.md) and [scenario evidence](verification/data-overlays-scenarios.md) |

| How do ordinary browser canvases differ from desktop placement, and what verifies retired sources? | [Output layout verification and exact requirement trace](verification/browser-desktop-output-layouts.md); [legacy credential inventory/revocation](mvp-runbook.md#retired-sources-and-hidden-legacy-credentials) |
| How does a module consume stream events? | [Event bus consumers](engineering/event-bus-consumers.md) |
| How are development and test runs kept away from the production install and OBS? | [Dev environment isolation evaluation](engineering/dev-environment-isolation.md) (BL-077, awaiting approval) |

| What product boundaries are intentional? | [Product plan](product-plan.md); its MVP sections describe the first delivery boundary, and later sections describe approved additions |
| What is still pending? | [Canonical backlog](backlog.md), including links to planned OpenSpec changes |
| What implemented behavior is required? | [Canonical OpenSpec capabilities](../openspec/specs); source and tests establish what actually runs when a discrepancy is found |
| What work is being proposed or completed? | [Active OpenSpec changes](../openspec/changes); task completion and archive status are distinct |
| What are the frontend conventions? | [Frontend guide](ai/frontend-agent-guide.md), [UI guidelines](ui-guidelines.md), [design tokens](design-tokens.md), and [UX spec](design/ui-refactor-mvp-ux-spec.md) |
| How was the management component migration verified? | [Management component consistency](verification/management-component-consistency.md): F1–F7, all 14 routes, native exceptions, independent stage reviews and final local gates |
| What versions and checks are authoritative? | [Root manifest](../package.json), package manifests, lockfile, TypeScript configurations, and [CI workflow](../.github/workflows/ci.yml) |
| How is provider security exercised against real runtimes and installed apps? | [Provider security acceptance](verification/provider-security.md), a dated matrix with commands, prerequisites, results, and physical verification limits |
| What was physically or interactively verified? | Dated records under [verification](verification), especially [desktop](verification/windows-desktop-tray-runtime.md), [shared surfaces](verification/shared-desktop-overlay.md), and [Screen Effects](verification/screen-effects.md) |

## Implemented Repository Shape

- `packages/core` owns browser-compatible contracts, schemas, matching, queues, media timing, and shared domain rules; `packages/test-support` owns reusable test helpers.
- `apps/server` owns Fastify, SQLite repositories and migrations, secrets, providers, assets, diagnostics, and runtime composition.
- `apps/web` serves route-based management, `/operator`, browser-source overlays, and the private desktop-overlay renderer.
- `apps/desktop` owns the Electron service process, management window, tray, private audio player, and private desktop overlay. Windows x64 runnable-folder packaging and short-lived verified CI artifacts are implemented.
- Alerts, Screen Effects, Timers, Music and Data Overlays are registered modules. Music and Data Overlays are disabled by default. Music uses an authenticated selected source with server-authoritative snapshots. Data values persist independently of canvases and use explicit Operator commands or configured authoritative follower polling. Alerts and Screen Effects retain independent playback queues; Timers use an independent server-authoritative lifecycle. Shared surfaces and global safety controls coordinate their outputs without combining their schedulers.
- Screen Effects supports one active set, unified weighted variants, draft variant removal, media-based duration, fades, and percentage media gain. Per-effect cooldown, default/weighted authoring kinds, and Screen Effect animation controls are no longer current authoring features.
- Registered local media uses version-pinned bounded streams for management previews, browser sources and private desktop recipients. The [local media specification](../openspec/specs/local-media-streaming/spec.md) defines integrity, ownership and resource bounds; [streaming acceptance](../openspec/changes/archive/2026-10-05-stream-local-media/final-acceptance.md) records validation and measurement limits for the change.

Installers, signing, automatic updates, non-Windows desktop delivery, LAN mode, Docker product delivery, and cloud hosting remain outside current delivery. Playwright's Docker test infrastructure is separate from product delivery.

## Active Change Reconciliation

The October 5, 2026 UTC reconciliation archived 21 completed changes under [the change archive](../openspec/changes/archive), using the `2026-10-05-` prefix. Before archival, canonical requirements were synchronized for automatic local-output rebinding, persistent event timers, repository error provenance, and the compact Operator panel. Other completed changes were already synchronized; newer timing, streaming, variant-removal and menu requirements were preserved rather than overwritten by older deltas. Historical acceptance limits remain with their archived records.

The following table preserves the October 5 reconciliation and records current data-overlay work; use the active change directory for the complete current inventory:

The October 11, 2026 UTC reconciliation archived three completed changes with the `2026-10-11-` prefix. The Pear re-pair fix and the NSIS installer switch synchronized their deltas into [Music source providers](../openspec/specs/music-source-providers/spec.md) and [Windows desktop runtime](../openspec/specs/windows-desktop-runtime/spec.md). The browser/desktop output layouts change was archived without a spec update because its slices had already synchronized canonical requirements, and the canonical specs carry newer scenarios its deltas lack.

The Data overlay changes were archived on December 15, 2026: [canvases and shared values](../openspec/changes/archive/2026-12-15-add-custom-data-overlays/tasks.md), [Twitch data](../openspec/changes/archive/2026-12-15-add-twitch-overlay-data/tasks.md) and [templates](../openspec/changes/archive/2026-12-15-add-data-overlay-templates/tasks.md). Their canonical specs were already synchronized. Real Twitch, OBS and desktop-over-game acceptance is recorded in [live Creator Goals](verification/live-creator-goals.md#real-acceptance-2026-12-13-and-2026-12-14). Data event rules remain active.

Three more changes were archived that day, after their last on-screen checks passed: the [live Music preview](../openspec/changes/archive/2026-12-15-add-live-music-layout-preview/tasks.md) (PR #180), [Timer stack direction](../openspec/changes/archive/2026-12-15-add-timer-stack-direction/tasks.md) (PR #185) and the [Videos shadow and caption](../openspec/changes/archive/2026-12-15-add-videos-shadow/tasks.md) (PR #188). Their deltas were synchronized with corrections to match the code: the Music requirement keeps the newer wording that retired test outputs and covers paused tracks, and the Timer badge and shadow rules account for reversed stacks.

Five changes remain active:

| Change | Remaining work |
| --- | --- |
| [add-streamerbot-named-triggers](../openspec/changes/add-streamerbot-named-triggers/proposal.md) | Streamer.bot named triggers for alerts, effects and timers; spec only, not implemented |
| [add-event-source-maintenance](../openspec/changes/add-event-source-maintenance/proposal.md) | Edit, replace and delete event sources (BL-067); spec only, awaiting review |
| [add-discord-voice-overlay](../openspec/changes/add-discord-voice-overlay/proposal.md) | Discord voice overlay with a setup wizard for the streamer's own Discord application (BL-111); spec only, awaiting review |
| [add-main-branch-changelog](../openspec/changes/add-main-branch-changelog/tasks.md) | Unimplemented proposal, 22 unchecked tasks; no root changelog or enforcing workflow |
| [add-data-overlay-event-rules](../openspec/changes/add-data-overlay-event-rules/tasks.md) | Bus prerequisite available after October 11 main merge; rules ready for implementation, while Streamer.bot globals still need real fixtures |

Persistent event timer recovery and correction requirements are now in [the canonical capability](../openspec/specs/persistent-event-timers/spec.md). The base Timer change is now [archived](../openspec/changes/archive/2026-10-05-add-timer-overlay-module/tasks.md) after the [focused packaged output/cue matrix](verification/timers.md#focused-packaged-timer-output-acceptance-2026-10-05) passed. Its base capabilities are synchronized into [Timer overlay](../openspec/specs/timer-overlay-module/spec.md) and [Timer automation](../openspec/specs/timer-automation-api/spec.md) specifications; the original idle-on-restart wording was reconciled with implemented paused recovery. Physical HTTP-button testing was user-confirmed, and Stream Deck plugin/profile certification remains outside Stream Jams scope.

The Music change is now [archived](../openspec/changes/archive/2026-10-05-add-music-widget-module/tasks.md) after completed automated checks and user-confirmed physical acceptance, including the artwork/responsiveness and flicker corrections. Its canonical source, widget and snapping requirements are synchronized. The [dated delivery record](verification/music-widget-module.md) and [scenario trace](verification/music-widget-scenarios.md) distinguish user observations from disposable-fixture checks; physical revocation of the user's registration was not performed. BL-028 is complete; Plex and Spotify remain separate BL-054 work. Archival does not merge or publish PR #154.

## Historical Records

Dated files under `superpowers/plans`, `superpowers/specs`, `verification`, and `audits`, archived OpenSpec changes, the July MVP review, and design captures preserve the evidence and decisions from their recorded date. Their test counts, host details, old labels, unchecked plan checklists, and pre-implementation descriptions do not establish current status. Do not rerun an old implementation plan solely because its original checklist is unchecked.

Keep historical measurements intact. Correct broken links, add a scope/date clarification when a snapshot appears current, and route current status to canonical specs and the backlog. A successful automated test does not refresh earlier physical-device, OBS, account, or native-shutdown acceptance evidence.
