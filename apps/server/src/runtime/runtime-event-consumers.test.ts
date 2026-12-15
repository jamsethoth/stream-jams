import { createScreenEffectDocument, eventTriggerSelectorSchema, type AlertEditorDocument, type AlertSetDetail, type AlertSetOverview, type EventBusActivityView } from "@stream-jams/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SqliteAssetRepository } from "../modules/assets/sqlite-asset-repository.js";
import { SqliteEventBusJournalRepository } from "../modules/events/sqlite-event-bus-journal-repository.js";
import { PlaybackCoordinator } from "../modules/playback/playback-coordinator.js";
import { EffectAdmissionService } from "../modules/screen-effects/effect-admission-service.js";
import { EffectPlaybackCoordinator } from "../modules/screen-effects/effect-playback-coordinator.js";
import { EffectPlaybackEligibilityService } from "../modules/screen-effects/effect-playback-eligibility-service.js";
import { SqliteEffectRepository } from "../modules/screen-effects/sqlite-effect-repository.js";
import { TimerRuntimeCoordinator } from "../modules/timers/timer-runtime-coordinator.js";
import { createProviderSecurityRuntimeFixture } from "../test-support/provider-security-runtime-fixture.js";

/** What each module's consumer promises the bus, the journal and Diagnostics, checked through the composed runtime. */
let fixture: Awaited<ReturnType<typeof createProviderSecurityRuntimeFixture>>;

beforeEach(async () => {
  fixture = await createProviderSecurityRuntimeFixture();
  await fixture.start();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fixture.close();
});

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fixture.request(path, method, body);
  const text = await response.text();
  expect(response.ok, `${method} ${path}: ${response.status} ${text}`).toBe(true);
  return (text === "" ? undefined : JSON.parse(text)) as T;
}

/** A follow alert, a follow Screen Effect and a timer that starts on a follow. Global pause keeps both queues still. */
async function configureFollowReactions() {
  const { composition } = fixture.runtime;
  const [set] = await request<AlertSetOverview[]>("/management/alert-sets");
  const detail = await request<AlertSetDetail>(`/management/alert-sets/${set!.id}`);
  const alertId = detail.inventory.find(alert => alert.eventType === "follow" && alert.kind === "default")!.id;
  const original = await request<AlertEditorDocument>(`/management/alerts/${alertId}/editor`);
  const document = { ...original, enabled: true,
    layers: [{ id: "text", name: "Message", type: "text", visible: true, order: 0, template: "Thanks, {userName}!", animation: { mode: "preset", entrance: "none", exit: "none", durationMs: 0, delayMs: 0, easing: "linear" } }],
    targetProfiles: original.targetProfiles.map(profile => ({ ...profile, enabled: profile.id === "landscape", reviewState: "ready", layerLayouts: [{ layerId: "text", x: 0, y: 0, width: 800, height: 200, zIndex: 0 }] })) };
  await request(`/management/alerts/${alertId}/editor`, "PUT", { document, confirmLiveImpact: true });
  await request("/overlay-modules/alerts/enabled", "PATCH", { enabled: true });
  await request("/overlay-modules/screen-effects/enabled", "PATCH", { enabled: true });
  await request("/playback/pause", "POST");

  vi.spyOn(EffectPlaybackEligibilityService.prototype, "referencesExist").mockResolvedValue(true);
  vi.spyOn(EffectPlaybackEligibilityService.prototype, "hasAvailableOutput").mockResolvedValue(true);
  const connection = composition.database.connection;
  await new SqliteAssetRepository(connection).save({ id: "effect-gif", originalFileName: "effect.gif", mediaType: "gif", mimeType: "image/gif", sizeBytes: 4, checksum: "sha256:effect", storagePath: "gif/effect.gif", durationMs: null });
  const selector = eventTriggerSelectorSchema.parse({ match: { kind: "canonical", type: "follow" }, sources: "any", conditions: [] });
  const draft = createScreenEffectDocument({ id: "effect", name: "Effect", defaultVariantId: "effect-variant" });
  await new SqliteEffectRepository(connection).save({ ...draft, enabled: true, bindings: [{ id: "binding", selector }],
    variants: [{ ...draft.variants[0]!, visual: { mediaType: "gif", assetId: "effect-gif", layout: { x: 0, y: 0, width: 1920, height: 1080, zIndex: 0 } }, visualOutputs: { browserSource: true, desktop: false } }] });
  const timer = composition.timerManagementService.createDefinition({ label: "Timer", durationMs: 300_000, iconAssetId: null, startAudioAssetId: null, endAudioAssetId: null,
    outputs: { browserSource: false, deviceRouteIds: [] }, eventRules: [{ enabled: true, selector, action: "start", amountMs: 0, quantityUnit: null, inactiveBehavior: "ignore" }] });
  return { timerId: timer.id };
}

const ingest = (id: string, type: "follow" | "raid" = "follow") => fixture.runtime.composition.eventIntakeService.ingestNormalizedEvent({
  id, type, providerId: "twitch", sourcePlatform: "twitch", ingestProvider: "twitch", occurredAt: new Date().toISOString(),
  actor: { id: `viewer-${id}`, displayName: "Viewer" }, message: null, metadata: {}, amount: type === "raid" ? 5 : null
});

function outcomes(sequence: number) {
  return Object.fromEntries(new SqliteEventBusJournalRepository(fixture.runtime.composition.database.connection).consumerOutcomes(sequence)
    .map(({ consumerId, outcome, referenceId }) => [consumerId, referenceId === null ? outcome : `${outcome} with reference`]));
}

const rows = (sql: string) => fixture.runtime.composition.database.connection.prepare(sql).all().map(row => ({ ...row }));

/** Error log entries about event handling, without the fields that differ on every run. */
async function eventErrors() {
  return (await fixture.readLogs()).split("\n").filter(line => line.includes("event-admission") || line.includes("events.bus-consumer"))
    .map(line => JSON.parse(line) as Record<string, unknown>);
}

it("registers the consumers under their persisted names, in order", () => {
  // The bus creates a cursor per consumer in registration order, and the cursor is keyed by the consumer's name.
  expect(rows("SELECT consumer_id FROM event_bus_consumer_cursors ORDER BY rowid").map(row => row.consumer_id))
    .toEqual(["alerts", "screen-effects", "timers", "twitch-data-sources", "videos"]);
});

it("delivers one event to Alerts, Screen Effects and Timers, and shows each module's outcome in Diagnostics", async () => {
  const { timerId } = await configureFollowReactions();
  const { composition } = fixture.runtime;
  const startNext = vi.spyOn(EffectPlaybackCoordinator.prototype, "startNext");

  expect((await ingest("follow-1")).status).toBe("accepted");
  expect((await ingest("raid-1", "raid")).status).toBe("accepted");

  expect(outcomes(1)).toEqual({ alerts: "admitted", "screen-effects": "admitted", timers: "admitted", "twitch-data-sources": "admitted", videos: "no-match" });
  expect(outcomes(2)).toEqual({ alerts: "no-match", "screen-effects": "no-match", timers: "no-match", "twitch-data-sources": "no-match", videos: "no-match" });
  expect(composition.playbackCoordinator.getSnapshot().queued.map(item => item.sourceEvent.id)).toEqual(["follow-1"]);
  expect(composition.effectPlaybackCoordinator.getSnapshot().queued.map(item => item.content.effectId)).toEqual(["effect"]);
  expect(composition.timerRuntimeCoordinator.getState(timerId)?.status).toBe("running");
  // Screen Effects playback is nudged after every event, matched or not.
  expect(startNext).toHaveBeenCalledTimes(2);

  const activity = await request<EventBusActivityView>("/management/diagnostics/event-bus");
  expect(activity.events.map(record => [record.eventType, record.consumers.map(consumer => `${consumer.consumerId}: ${consumer.outcome}`)])).toEqual([
    ["raid", ["alerts: no-match", "screen-effects: no-match", "timers: no-match", "twitch-data-sources: no-match", "videos: no-match"]],
    ["follow", ["alerts: admitted", "screen-effects: admitted", "timers: admitted", "twitch-data-sources: admitted", "videos: no-match"]]
  ]);
  expect(rows("SELECT status, correlation_id FROM event_logs ORDER BY rowid")).toEqual([
    { status: "received", correlation_id: "event:twitch:follow-1" }, { status: "processed", correlation_id: "event:twitch:follow-1" },
    { status: "received", correlation_id: "event:twitch:raid-1" }, { status: "processed", correlation_id: "event:twitch:raid-1" }
  ]);
  expect(await eventErrors()).toEqual([]);
});

it("isolates a failing module, tries it once and logs it under its own module", async () => {
  const { timerId } = await configureFollowReactions();
  const { composition } = fixture.runtime;
  const effects = vi.spyOn(EffectAdmissionService.prototype, "handleEvent").mockRejectedValueOnce(new TypeError("Effect storage unavailable"));
  const timers = vi.spyOn(TimerRuntimeCoordinator.prototype, "start").mockRejectedValueOnce(new Error("Timer storage unavailable"));
  expect((await ingest("follow-1")).status).toBe("accepted");
  // A module that reports its own failure has no bus reference, and the bus records no delivery failure for it.
  expect(outcomes(1)).toMatchObject({ alerts: "admitted", "screen-effects": "failed", timers: "failed", videos: "no-match" });
  expect(effects).toHaveBeenCalledOnce();
  expect(timers).toHaveBeenCalledOnce();
  expect(rows("SELECT * FROM event_bus_delivery_failures")).toEqual([]);

  const alerts = vi.spyOn(PlaybackCoordinator.prototype, "enqueueEvent").mockRejectedValueOnce(new Error("Alert storage unavailable"));
  expect((await ingest("follow-2")).status).toBe("accepted");
  expect(outcomes(2)).toMatchObject({ alerts: "failed with reference", "screen-effects": "admitted", timers: "admitted", videos: "no-match" });
  expect(alerts).toHaveBeenCalledOnce();
  expect(rows("SELECT sequence, consumer_id, attempts, error_message FROM event_bus_delivery_failures"))
    .toEqual([{ sequence: 2, consumer_id: "alerts", attempts: 1, error_message: "Alert storage unavailable" }]);
  expect(composition.timerRuntimeCoordinator.getState(timerId)?.status).toBe("running");

  const errors = await eventErrors();
  expect(errors).toHaveLength(3);
  expect(errors).toEqual(expect.arrayContaining([
    // The Screen Effects entry names the error type only; the other two carry the exception.
    expect.objectContaining({ level: "ERROR", message: "Screen Effects trigger handling failed", component: "screen-effects", event: "screen-effects.event-admission", correlationId: "event:follow-1",
      details: { errorName: "TypeError" }, exception: null }),
    expect.objectContaining({ level: "ERROR", message: "Timer event handling failed", component: "timers", event: "timers.event-admission", correlationId: "event:twitch:follow-1",
      details: { eventType: "follow" }, exception: expect.objectContaining({ message: "Timer storage unavailable" }) }),
    expect.objectContaining({ level: "ERROR", message: "Event bus consumer failed", component: "events", event: "events.bus-consumer", correlationId: "event:twitch:follow-2",
      details: { consumerId: "alerts", sequence: 2, attempts: 1, referenceId: expect.any(String) }, exception: expect.objectContaining({ message: "Alert storage unavailable" }) })
  ]));
});

it.each([
  ["alerts", (run: () => Promise<never>) => vi.spyOn(PlaybackCoordinator.prototype, "enqueueEvent").mockImplementationOnce(run)],
  ["screen-effects", (run: () => Promise<never>) => vi.spyOn(EffectAdmissionService.prototype, "handleEvent").mockImplementationOnce(run)],
  ["timers", (run: () => Promise<never>) => vi.spyOn(TimerRuntimeCoordinator.prototype, "start").mockImplementationOnce(run)]
] as const)("records a %s delivery that is under way before the runtime closes its storage", async (consumerId, intercept) => {
  await configureFollowReactions();
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const delivery = intercept(async () => { await blocked; throw new Error("Interrupted"); });
  const journal = SqliteEventBusJournalRepository.prototype;
  const recorded = vi.spyOn(journal, "recordOutcome");
  const failed = vi.spyOn(journal, "recordFailure");
  const event = { type: "follow", providerId: "twitch", sourcePlatform: "twitch", ingestProvider: "twitch", actor: { id: "viewer", displayName: "Viewer" }, message: null, metadata: {}, amount: null };
  const receipt = await request<{ consumers: { consumerId: string; outcome: string }[] }>("/management/events/manual", "POST", { action: { kind: "simulate-canonical", event } });
  expect(delivery).toHaveBeenCalledOnce();
  expect(receipt.consumers.find(consumer => consumer.consumerId === consumerId)?.outcome).toBe("pending");

  let closed = false;
  const closing = fixture.runtime.composition.close().then(() => { closed = true; });
  await new Promise(resolve => setTimeout(resolve, 100));
  expect(closed).toBe(false);
  release();
  await closing;

  if (consumerId === "alerts") expect(failed).toHaveBeenCalledWith(expect.objectContaining({ consumerId, attempts: 1, errorMessage: "Interrupted" }));
  else expect(recorded).toHaveBeenCalledWith(1, consumerId, "failed", null, expect.any(String));
  expect([...recorded.mock.results, ...failed.mock.results].map(result => result.type)).not.toContain("throw");
});
