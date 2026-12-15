import { mkdir, mkdtemp, rm, writeFile, readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ActionableManagementError,
  AlertEditorDocument,
  AppConfig,
  AppConfigUpdate,
  AudioPlaybackSink,
  ConfigStore,
  ConfigurationBackupArchive,
  DesktopAudioTransport,
  DesktopOverlayTransport,
  SecretRef,
  SecretStore,
  TwitchCustomRewardCatalog
} from "@stream-jams/core";
import { describe, expect, it, vi } from "vitest";
import type {
  TwitchApiClient,
  TwitchCurrentUser,
  TwitchRewardApiClient,
  TwitchTokenGrant,
  TwitchValidatedToken
} from "../modules/twitch/twitch-api-client.js";
import type {
  TwitchEventSubApiClient,
  TwitchEventSubCreateSubscriptionResult,
  TwitchEventSubSocket
} from "../modules/twitch/twitch-eventsub-client.js";
import * as runtimeComposition from "./runtime-composition.js";
import { createRuntimeAppComposition } from "./runtime-composition.js";
import { LocalAssetStore } from "../modules/assets/local-asset-store.js";
import { SqliteAssetRepository } from "../modules/assets/sqlite-asset-repository.js";
import { SqliteAssetRetirementRepository } from "../modules/assets/sqlite-asset-retirement-repository.js";
import { SqliteTwitchAccountRepository } from "../modules/twitch/sqlite-twitch-account-repository.js";
import { createTwitchTokenSecretRef, defaultTwitchOAuthScopes, defaultTwitchClientId } from "../modules/twitch/twitch-oauth-service.js";
import { ingestTwitchEventSubNotification } from "../modules/twitch/twitch-event-source.js";

it("reconciles Creator Goals through the real central bus and resnapshots persisted bindings on restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "stream-jams-goal-runtime-"));
  let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;
  let nowMs = Date.parse("2026-10-11T12:00:01Z");
  const scopes = [...defaultTwitchOAuthScopes, "channel:read:goals"];
  const account = { accountId: "synthetic-goal-account", login: "synthetic", displayName: "Synthetic", scopes, connectedAt: "2026-10-11T12:00:00Z", updatedAt: "2026-10-11T12:00:00Z" };
  const goal = { id: "synthetic-goal", broadcaster_id: account.accountId, broadcaster_name: "Synthetic", broadcaster_login: "synthetic", type: "follower", description: "Synthetic goal", current_amount: 4, target_amount: 20, started_at: account.connectedAt };
  const snapshot = deferred<{ goals: typeof goal[]; rateResetEpochMs: null }>();
  const getCreatorGoals = vi.fn(async () => ({ goals: [goal], rateResetEpochMs: null })); getCreatorGoals.mockReturnValueOnce(snapshot.promise);
  const sockets: RuntimeGoalSocket[] = [];
  const secretStore = new TestSecretStore();
  const options = { homeDirectory: root, webBuildDirectory: await createWebBuildFixture(root), configStore: new StaticConfigStore(createConfig(root)), environment: {}, secretStore,
    now: () => new Date(nowMs), scheduleRecurring: () => ({}), cancelRecurring: () => {},
    twitchApiClient: { startDeviceAuthorization: vi.fn(), pollDeviceAuthorization: vi.fn(), refreshUserToken: vi.fn(), getCurrentUser: vi.fn(), validateToken: async () => ({ clientId: defaultTwitchClientId, login: account.login, scopes, userId: account.accountId, expiresIn: 3600 }) },
    twitchDataApiClient: { getFollowerTotal: vi.fn(), getCreatorGoals },
    twitchEventSubApiClient: { createSubscription: async ({ subscription }: Parameters<TwitchEventSubApiClient["createSubscription"]>[0]) => ({ id: subscription.type, status: "enabled", type: subscription.type }) },
    twitchEventSubSocketFactory: () => { const socket = new RuntimeGoalSocket(); sockets.push(socket); return socket; } };
  const welcome = () => ({ metadata: { message_type: "session_welcome", message_timestamp: new Date(nowMs).toISOString() }, payload: { session: { id: `session-${sockets.length}`, status: "connected", connected_at: new Date(nowMs).toISOString(), keepalive_timeout_seconds: 60 } } });
  try {
    composition = await createRuntimeAppComposition(options);
    await new SqliteTwitchAccountRepository(composition.database.connection).saveAccount(account);
    await secretStore.setSecret(createTwitchTokenSecretRef(account.accountId, "access_token"), "synthetic-token");
    let headers = managementAuthHeaders(await composition.app.inject({ method: "POST", url: "/auth/management/sessions" }));
    const created = await composition.app.inject({ method: "POST", url: "/data-overlays/sources/twitch/goals", headers, payload: { name: "Creator goal", binding: { mode: "active-type", type: "follower" } } });
    expect(created.statusCode, created.body).toBe(201); expect(getCreatorGoals).not.toHaveBeenCalled();
    await composition.twitchEventSource.connectStoredAccount(); await sockets[0]!.emitMessage(welcome());
    await vi.waitFor(() => expect(getCreatorGoals).toHaveBeenCalledOnce());
    nowMs += 1000;
    const notification = (phase: "progress" | "end") => ({ metadata: { message_id: `goal-${phase}`, message_type: "notification", message_timestamp: new Date(nowMs).toISOString(), subscription_type: `channel.goal.${phase}`, subscription_version: "1" }, payload: { subscription: { id: `subscription-${phase}`, type: `channel.goal.${phase}`, version: "1", condition: { broadcaster_user_id: account.accountId } }, event: { id: goal.id, broadcaster_user_id: account.accountId, broadcaster_user_name: account.displayName, type: goal.type, description: goal.description, current_amount: 8, target_amount: 20, started_at: goal.started_at, ...(phase === "end" ? { ended_at: new Date(nowMs).toISOString(), is_achieved: false } : {}) } } });
    const progress = await ingestTwitchEventSubNotification(composition.eventIntakeService, notification("progress"));
    expect(progress.status, JSON.stringify(progress)).toBe("accepted");
    snapshot.resolve({ goals: [goal], rateResetEpochMs: null });
    await vi.waitFor(() => expect(composition!.dataOverlayService.getState().values[0]?.content).toBe(8));
    const status = (await composition.app.inject({ url: "/data-overlays/sources/twitch", headers })).json();
    expect(status.goals.bindings[0]).toMatchObject({ state: "current", selectedGoalId: goal.id });
    nowMs += 1000;
    expect((await ingestTwitchEventSubNotification(composition.eventIntakeService, notification("end"))).status).toBe("accepted");
    await vi.waitFor(async () => expect((await composition!.app.inject({ url: "/data-overlays/sources/twitch", headers })).json().goals.bindings[0].state).toBe("ended"));
    await composition.close(); composition = undefined;
    getCreatorGoals.mockResolvedValue({ goals: [{ ...goal, id: "replacement", current_amount: 2 }], rateResetEpochMs: null });
    composition = await createRuntimeAppComposition(options);
    headers = managementAuthHeaders(await composition.app.inject({ method: "POST", url: "/auth/management/sessions" }));
    expect((await composition.app.inject({ url: "/data-overlays/sources/twitch", headers })).json().goals.state).not.toBe("current");
    await composition.twitchEventSource.connectStoredAccount(); await sockets[1]!.emitMessage(welcome());
    await vi.waitFor(() => expect(composition!.dataOverlayService.getState().values[0]?.content).toBe(2));
    expect(composition.dataOverlayService.getState().goals[0]?.id).toBe(created.json().goals[0].id);
  } finally { snapshot.resolve({ goals: [], rateResetEpochMs: null }); await composition?.close(); await rm(root, { recursive: true, force: true }); }
});

class RuntimeGoalSocket implements TwitchEventSubSocket {
  #message: ((event: { readonly data: unknown }) => void | Promise<void>) | undefined;
  addEventListener(event: "open", listener: () => void): void;
  addEventListener(event: "message", listener: (event: { readonly data: unknown }) => void | Promise<void>): void;
  addEventListener(event: "close", listener: (event: { readonly code?: number; readonly reason?: string }) => void): void;
  addEventListener(event: "error", listener: (event: unknown) => void): void;
  addEventListener(event: string, listener: unknown): void { if (event === "message") this.#message = listener as (event: { readonly data: unknown }) => void | Promise<void>; }
  close(): void {}
  async emitMessage(message: unknown): Promise<void> { await this.#message?.({ data: JSON.stringify(message) }); }
}

it("serves explicit provider source selection and readonly commands through real disposable runtime then revalidates on restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "stream-jams-twitch-data-"));
  let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;
  const secretStore = new TestSecretStore();
  const getFollowerTotal = vi.fn(async () => ({ total: 990, rateResetEpochMs: null }));
  const twitchApiClient: TwitchApiClient = {
    startDeviceAuthorization: vi.fn(), pollDeviceAuthorization: vi.fn(), refreshUserToken: vi.fn(), getCurrentUser: vi.fn(),
    validateToken: async () => ({ clientId: defaultTwitchClientId, login: "synthetic", scopes: defaultTwitchOAuthScopes, userId: "synthetic-broadcaster", expiresIn: 3600 })
  };
  const options = { homeDirectory: root, webBuildDirectory: await createWebBuildFixture(root), configStore: new StaticConfigStore(createConfig(root)), environment: {}, secretStore,
    scheduleRecurring: () => ({}), cancelRecurring: () => {}, twitchApiClient, twitchDataApiClient: { getFollowerTotal, getCreatorGoals: vi.fn() } };
  try {
    composition = await createRuntimeAppComposition(options);
    let headers = managementAuthHeaders(await composition.app.inject({ method: "POST", url: "/auth/management/sessions" }));
    expect((await composition.app.inject({ url: "/data-overlays/sources/twitch", headers })).json()).toMatchObject({ follower: { state: "unconfigured", broadcasterId: null }, goals: { state: "disconnected" } });
    const account = { accountId: "synthetic-broadcaster", login: "synthetic", displayName: "Synthetic", scopes: defaultTwitchOAuthScopes, connectedAt: "2026-10-08T00:00:00Z", updatedAt: "2026-10-08T00:00:00Z" };
    await new SqliteTwitchAccountRepository(composition.database.connection).saveAccount(account);
    await secretStore.setSecret(createTwitchTokenSecretRef(account.accountId, "access_token"), "synthetic-token");
    const forged = await composition.app.inject({ method: "POST", url: "/data-overlays/values", headers, payload: { name: "Forged", kind: "integer", resetDefault: 0, resetGroupId: null, source: { provider: "twitch", kind: "follower-total", broadcasterId: "other" } } });
    expect(forged.statusCode).toBe(400);
    const created = await composition.app.inject({ method: "POST", url: "/data-overlays/sources/twitch/followers", headers, payload: { name: "Synthetic followers" } });
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json().values[0].id as string;
    await vi.waitFor(() => expect(composition!.dataOverlayService.getState().values[0]?.content).toBe(990));
    expect((await composition.app.inject({ url: "/data-overlays/sources/twitch", headers })).json()).toMatchObject({ follower: { state: "current", broadcasterId: account.accountId, valueIds: [id] }, goals: { state: "reauthorization-required" } });
    expect((await composition.app.inject({ url: "/data-overlays/templates", headers })).json().templates).toHaveLength(4);
    const canvasInput = { name: "Follower badge", enabled: false, order: 0, outputs: { browser: true, desktop: false }, mappings: [{slotId:"count",mapping:{kind:"value",valueId:id}}] };
    const badge = await composition.app.inject({method:"POST",url:"/data-overlays/templates/counter-badge/instantiate",headers,payload:canvasInput});
    expect(badge.statusCode,badge.body).toBe(201);
    const saved = await composition.app.inject({method:"POST",url:"/data-overlays/templates/save",headers,payload:{name:"Configured follower badge",canvasId:badge.json().canvases[0].id}});
    expect(saved.statusCode,saved.body).toBe(201);
    const providerTemplate = saved.json().templates.find((template:{origin:string})=>template.origin==="user");
    expect(providerTemplate.slots[0].requiredSource).toEqual({provider:"twitch",kind:"follower-total"});
    expect(JSON.stringify(providerTemplate)).not.toContain(account.accountId);expect(JSON.stringify(providerTemplate)).not.toContain(id);
    const reused = await composition.app.inject({method:"POST",url:`/data-overlays/templates/${providerTemplate.id}/instantiate`,headers,payload:{...canvasInput,name:"Reused follower badge",mappings:[{slotId:providerTemplate.slots[0].id,mapping:{kind:"value",valueId:id}}]}});
    expect(reused.statusCode,reused.body).toBe(201);
    const readonly = await composition.app.inject({ method: "POST", url: `/operator/data-overlays/values/${id}/reset`, headers, payload: {} });
    expect(readonly.statusCode).toBe(409); expect(readonly.json().error.code).toBe("DATA_SOURCE_READ_ONLY");
    await composition.close(); composition = undefined;
    getFollowerTotal.mockResolvedValue({ total: 980, rateResetEpochMs: null });
    composition = await createRuntimeAppComposition(options);
    headers = managementAuthHeaders(await composition.app.inject({ method: "POST", url: "/auth/management/sessions" }));
    await vi.waitFor(() => expect(composition!.dataOverlayService.getState().values[0]).toMatchObject({ content: 980, source: { provider: "twitch", kind: "follower-total", broadcasterId: account.accountId } }));
    expect((await composition.app.inject({ url: "/data-overlays/sources/twitch", headers })).json().follower.state).toBe("current");
    expect(composition.dataTemplateService.getCatalog().templates.find(template=>template.id===providerTemplate.id)).toEqual(providerTemplate);
  } finally { await composition?.close(); await rm(root, { recursive: true, force: true }); }
});

it("starts without waiting for a stalled Twitch follower refresh", async () => {
  const root = await mkdtemp(join(tmpdir(), "stream-jams-twitch-stall-"));
  let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;
  const secretStore = new TestSecretStore();
  const stalled = deferred<{ total: number; rateResetEpochMs: null }>();
  let starting: ReturnType<typeof createRuntimeAppComposition> | undefined;
  const getFollowerTotal = vi.fn(async () => ({ total: 990, rateResetEpochMs: null }));
  const account = { accountId: "synthetic-broadcaster", login: "synthetic", displayName: "Synthetic", scopes: defaultTwitchOAuthScopes, connectedAt: "2026-10-08T00:00:00Z", updatedAt: "2026-10-08T00:00:00Z" };
  const twitchApiClient: TwitchApiClient = {
    startDeviceAuthorization: vi.fn(), pollDeviceAuthorization: vi.fn(), refreshUserToken: vi.fn(), getCurrentUser: vi.fn(),
    validateToken: async () => ({ clientId: defaultTwitchClientId, login: account.login, scopes: defaultTwitchOAuthScopes, userId: account.accountId, expiresIn: 3600 })
  };
  const options = { homeDirectory: root, webBuildDirectory: await createWebBuildFixture(root), configStore: new StaticConfigStore(createConfig(root)), environment: {}, secretStore,
    scheduleRecurring: () => ({}), cancelRecurring: () => {}, twitchApiClient, twitchDataApiClient: { getFollowerTotal, getCreatorGoals: vi.fn() } };
  const withinOneSecond = <T,>(work: Promise<T>) => Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("waited on the Twitch refresh")), 1000))]);
  try {
    composition = await createRuntimeAppComposition(options);
    await new SqliteTwitchAccountRepository(composition.database.connection).saveAccount(account);
    await secretStore.setSecret(createTwitchTokenSecretRef(account.accountId, "access_token"), "synthetic-token");
    const headers = managementAuthHeaders(await composition.app.inject({ method: "POST", url: "/auth/management/sessions" }));
    expect((await composition.app.inject({ method: "POST", url: "/data-overlays/sources/twitch/followers", headers, payload: { name: "Followers" } })).statusCode).toBe(201);
    await vi.waitFor(() => expect(composition!.dataOverlayService.getState().values[0]?.content).toBe(990));
    await composition.close(); composition = undefined;
    getFollowerTotal.mockReturnValue(stalled.promise);
    starting = createRuntimeAppComposition(options);
    composition = await withinOneSecond(starting);
    await vi.waitFor(() => expect(getFollowerTotal).toHaveBeenCalledTimes(2));
  } finally { stalled.resolve({ total: 990, rateResetEpochMs: null }); await (composition ?? await starting)?.close(); await rm(root, { recursive: true, force: true }); }
});

it.each(["EBUSY", "EACCES", "EPERM"])("starts with persisted retirement %s and retries cleanup while current media stays readable", async code => {
  const testRoot = await mkdtemp(join(tmpdir(), "stream-jams-retirement-startup-"));
  let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;
  const options = {
    homeDirectory: testRoot,
    webBuildDirectory: await createWebBuildFixture(testRoot),
    configStore: new StaticConfigStore(createConfig(testRoot)),
    environment: {}, secretStore: new TestSecretStore(),
    scheduleRecurring: () => ({ scheduled: true }), cancelRecurring: () => {}
  };
  const originalDelete = LocalAssetStore.prototype.delete;
  let blocked = true;
  const deletion = vi.spyOn(LocalAssetStore.prototype, "delete").mockImplementation(async function (this: LocalAssetStore, storagePath) {
    if (blocked && storagePath === "old.webm") throw Object.assign(new Error("retired file is busy"), { code });
    return originalDelete.call(this, storagePath);
  });
  try {
    composition = await createRuntimeAppComposition(options);
    await mkdir(join(testRoot, "assets"), { recursive: true });
    await writeFile(join(testRoot, "assets", "old.webm"), "old");
    await writeFile(join(testRoot, "assets", "new.webm"), "new");
    const assets = new SqliteAssetRepository(composition.database.connection);
    const current = { id: "asset", originalFileName: "media.webm", mediaType: "video" as const, mimeType: "video/webm", sizeBytes: 3,
      checksum: `sha256:${createHash("sha256").update("new").digest("hex")}`, storagePath: "new.webm", durationMs: 1000 };
    await assets.save({ ...current, storagePath: "old.webm" });
    await assets.save(current);
    await composition.close();
    composition = undefined;
    await rm(join(testRoot, "data", "logs"), { recursive: true, force: true });
    composition = await createRuntimeAppComposition(options);
    expect((await composition.app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    const retirements = new SqliteAssetRetirementRepository(composition.database.connection);
    expect(retirements.list()).toEqual([{ storagePath: "old.webm", assetId: "asset" }]);
    await composition.localMediaService.acquire("current", ["asset"]);
    await expect(composition.localMediaService.verify("current", "asset", AbortSignal.timeout(5000))).resolves.toBeUndefined();
    await vi.waitFor(async () => {
      const logDirectory = join(testRoot, "data", "logs");
      const logs = await Promise.all((await readdir(logDirectory)).filter(name => name.endsWith(".jsonl")).map(name => readFile(join(logDirectory, name), "utf8")));
      expect(logs.join("\n")).toContain("Retired media cleanup will be retried");
      expect(logs.join("\n")).toContain("retired file is busy");
    });
    blocked = false;
    await composition.localMediaService.reconcile();
    expect(retirements.list()).toEqual([]);
    await expect(readFile(join(testRoot, "assets", "old.webm"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(testRoot, "assets", "new.webm"), "utf8")).toBe("new");
  } finally {
    blocked = false;
    await composition?.close();
    deletion.mockRestore();
    await rm(testRoot, { recursive: true, force: true });
  }
});

type RuntimeErrorConverter = (
  providerName: string,
  status: {
    readonly state: "error";
    readonly message: string | null;
    readonly lastErrorAt: string | null;
    readonly referenceId: string | null;
    readonly reason?: "authorization-update-required";
  }
) => ActionableManagementError | null;

const toEventSourceRuntimeError = (runtimeComposition as {
  readonly toEventSourceRuntimeError?: RuntimeErrorConverter;
}).toEventSourceRuntimeError;

describe("toEventSourceRuntimeError", () => {
  it("keeps the inline recovery text and gates Diagnostics by the runtime reference", () => {
    expect(toEventSourceRuntimeError).toBeTypeOf("function");

    expect(toEventSourceRuntimeError!("Main Twitch", {
      state: "error",
      message: "Twitch EventSub WebSocket error",
      lastErrorAt: "2026-07-18T12:00:00.000Z",
      referenceId: null
    })).toEqual(expect.objectContaining({
      nextStep: "Review the provider connection and reconnect it before retrying.",
      referenceId: null,
      correction: null
    }));

    expect(toEventSourceRuntimeError!("Main Twitch", {
      state: "error",
      message: "Twitch EventSub WebSocket error",
      lastErrorAt: "2026-07-18T12:00:00.000Z",
      referenceId: "ref-twitch-runtime"
    })).toEqual(expect.objectContaining({
      nextStep: "Review the provider connection and reconnect it before retrying.",
      referenceId: "ref-twitch-runtime",
      correction: {
        label: "Open diagnostics",
        route: "/manage/diagnostics?reference=ref-twitch-runtime"
      }
    }));
  });

  it("asks for a Twitch reconnect when the status names an authorization update as the reason, not by its message", () => {
    const message = "Twitch authorization update required. Reconnect Twitch to grant the added event permissions.";
    expect(toEventSourceRuntimeError!("Main Twitch", {
      state: "error",
      message,
      lastErrorAt: "2026-07-18T12:00:00.000Z",
      referenceId: "ref-twitch-scopes",
      reason: "authorization-update-required"
    })).toEqual(expect.objectContaining({
      cause: message,
      nextStep: "Reconnect Twitch to grant the added event permissions."
    }));

    expect(toEventSourceRuntimeError!("Main Twitch", {
      state: "error",
      message,
      lastErrorAt: "2026-07-18T12:00:00.000Z",
      referenceId: "ref-twitch-scopes"
    })).toEqual(expect.objectContaining({
      nextStep: "Review the provider connection and reconnect it before retrying."
    }));
  });
});

describe("Twitch reward catalog runtime composition", () => {
  it("answers the protected route through an independently injected reward API client", async () => {
    const testRoot = await mkdtemp(join(tmpdir(), "stream-jams-reward-runtime-"));
    const now = createAdvancingClock();
    const oauthClient = new RuntimeTwitchOAuthClient();
    const rewardClient = new RuntimeTwitchRewardClient();
    const secretStore = new TestSecretStore();
    let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;

    try {
      composition = await createRuntimeAppComposition({
        homeDirectory: testRoot,
        webBuildDirectory: await createWebBuildFixture(testRoot),
        configStore: new StaticConfigStore(createConfig(testRoot)),
        environment: { TWITCH_CLIENT_ID: "test-client" },
        secretStore,
        twitchApiClient: oauthClient,
        twitchRewardApiClient: rewardClient,
        twitchEventSubApiClient: new RuntimeTwitchEventSubApiClient(),
        twitchEventSubSocketFactory: () => {
          throw new Error("Twitch EventSub socket must not open in this test");
        },
        now: now.read,
        scheduleRecurring: () => ({ scheduled: true }),
        cancelRecurring: () => {}
      });
      const session = await composition.app.inject({ method: "POST", url: "/auth/management/sessions" });
      const headers = managementAuthHeaders(session);
      const start = await composition.app.inject({ method: "POST", url: "/twitch/auth/start", headers });
      now.advance(5_000);
      const authorization = start.json() as { readonly authorizationId: string };
      const poll = await composition.app.inject({
        method: "POST",
        url: "/twitch/auth/poll",
        headers,
        payload: { authorizationId: authorization.authorizationId }
      });

      const response = await composition.app.inject({ method: "GET", url: "/twitch/custom-rewards", headers });

      expect(start.statusCode, start.body).toBe(200);
      expect(poll.statusCode, poll.body).toBe(200);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toEqual(runtimeCatalog);
      expect(rewardClient.requests).toEqual([
        {
          accessToken: "access-token-1",
          clientId: "test-client",
          broadcasterId: "broadcaster-1"
        }
      ]);
    } finally {
      await composition?.close();
      await rm(testRoot, { recursive: true, force: true });
    }
  });
});

it("serves audio routes over loopback, observes Alerts mute, and retains bindings across a CLI restart", async () => {
  const testRoot = await mkdtemp(join(tmpdir(), "stream-jams-audio-runtime-"));
  let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;
  const testOutput = vi.fn<(deviceId: string) => Promise<void>>(async () => {});
  const devicePlayback = deferred<{ readonly failedRouteIds: readonly string[] }>();
  const play = vi.fn<AudioPlaybackSink["play"]>(() => devicePlayback.promise);
  const closeAudio = vi.fn(async () => {});
  try {
    const options = {
      homeDirectory: testRoot,
      webBuildDirectory: await createWebBuildFixture(testRoot),
      configStore: new StaticConfigStore(createConfig(testRoot)), environment: {}, secretStore: new TestSecretStore(),
      scheduleRecurring: () => ({ scheduled: true }), cancelRecurring: () => {}
    };
    composition = await createRuntimeAppComposition({ ...options,
      audioPlaybackSink: { play, close: closeAudio, stop: async () => {}, setMuted: async () => {}, setModuleMutes: async () => {} },
      audioDeviceHost: {
      listOutputDevices: async () => [{ deviceId: "test-device", label: "Test output" }], testOutput
    } });
    const address = await composition.app.listen({ host: "127.0.0.1", port: 0 });
    expect((await fetch(`${address}/health`)).status).toBe(200);
    expect((await fetch(`${address}/audio/routes`)).status).toBe(401);
    const session = await fetch(`${address}/auth/management/sessions`, { method: "POST" });
    const sessionData = await session.json() as { id: string; csrfToken: string };
    const headers = { authorization: `Bearer ${sessionData.id}`, "x-stream-jams-csrf": sessionData.csrfToken, "content-type": "application/json" };
    const created = await fetch(`${address}/audio/routes`, { method: "POST", headers, body: JSON.stringify({ name: "Private", deviceId: "test-device", autoFollowDeviceName: true }) });
    expect(created.status).toBe(201);
    const route = await created.json() as { id: string };
    await composition.playbackOperationsService.setSafety({ muted: true });
    const muted = await fetch(`${address}/audio/routes/${route.id}/test`, { method: "POST", headers, body: "{}" });
    expect(await muted.json()).toEqual({ routeId: route.id, muted: true });
    expect(testOutput).not.toHaveBeenCalled();
    await composition.playbackOperationsService.setSafety({ muted: false });
    const played = await fetch(`${address}/audio/routes/${route.id}/test`, { method: "POST", headers, body: "{}" });
    expect(await played.json()).toEqual({ routeId: route.id, muted: false });
    expect(testOutput).toHaveBeenCalledExactlyOnceWith("test-device");
    const createdSet = await fetch(`${address}/management/alert-sets`, {
      method: "POST", headers, body: JSON.stringify({ name: "Audio test alerts" })
    });
    expect(createdSet.status).toBe(201);
    const set = await createdSet.json() as { readonly id: string };
    const createdAlert = await fetch(`${address}/management/alert-sets/${set.id}/alerts`, {
      method: "POST",
      headers,
      body: JSON.stringify({ eventType: "follow", name: "Audio test" })
    });
    expect(createdAlert.status).toBe(201);
    const alert = await createdAlert.json() as { readonly id: string };
    const activationEditor = await fetch(`${address}/management/alerts/${alert.id}/editor`, { headers });
    expect(activationEditor.status).toBe(200);
    const activationDocument = await activationEditor.json() as AlertEditorDocument;
    const activationLayer = {
      id: "activation-shape",
      name: "Activation shape",
      type: "shape" as const,
      visible: true,
      order: 0,
      animation: { mode: "preset" as const, entrance: "none", exit: "none", durationMs: 0, delayMs: 0, easing: "linear" },
      fill: "#FFFFFFFF"
    };
    const savedForActivation = await fetch(`${address}/management/alerts/${alert.id}/editor`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        document: {
          ...activationDocument,
          layers: [activationLayer],
          targetProfiles: activationDocument.targetProfiles.map((profile) => profile.id === "landscape"
            ? { ...profile, enabled: true, reviewState: "ready", layerLayouts: [{ layerId: activationLayer.id, x: 0, y: 0, width: 100, height: 100, zIndex: 0 }] }
            : { ...profile, enabled: false, reviewState: "needs-review" })
        },
        confirmLiveImpact: true
      })
    });
    expect(savedForActivation.status, await savedForActivation.text()).toBe(200);
    const enabled = await fetch(`${address}/management/alerts/${alert.id}/enabled`, {
      method: "PATCH", headers, body: JSON.stringify({ enabled: true })
    });
    expect(enabled.status).toBe(200);
    const activated = await fetch(`${address}/management/alert-sets/${set.id}/activate`, {
      method: "POST", headers, body: JSON.stringify({ confirmWarnings: true })
    });
    expect(activated.status, await activated.text()).toBe(200);
    const editor = await fetch(`${address}/management/alerts/${alert.id}/editor`, { headers });
    expect(editor.status).toBe(200);
    const document = await editor.json() as {
      readonly layers: readonly object[];
      readonly [key: string]: unknown;
    };
    await mkdir(join(testRoot, "assets", "audio"), { recursive: true });
    await writeFile(join(testRoot, "assets", "audio", "test-tone.mp3"), Buffer.from("ID3"));
    composition.database.connection.prepare("INSERT INTO asset_metadata VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run("test-tone", "test-tone.mp3", "audio", "audio/mpeg", 3, `sha256:${createHash("sha256").update("ID3").digest("hex")}`, "audio/test-tone.mp3", 3000);
    const sent = await fetch(`${address}/management/alerts/${alert.id}/editor/test`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        document: {
          ...document,
          outputs: { browserSource: false, deviceRouteIds: [route.id] },
          layers: [
            ...document.layers,
            {
              id: "sound", name: "Test tone", type: "audio", visible: true,
              order: document.layers.length, assetId: "test-tone", volume: 0.5,
              animation: {
                mode: "preset", entrance: "none", exit: "none", durationMs: 0,
                delayMs: 0, easing: "linear"
              }
            }
          ]
        },
        targetProfileId: null,
        samplePayload: { userName: "Viewer" },
        includeAudio: true,
        includeTts: true
      })
    });
    const sentBody = await sent.json() as Record<string, unknown>;
    expect(sent.status, JSON.stringify(sentBody)).toBe(200);
    expect(sentBody).toMatchObject({
      targetProfileId: null,
      referenceId: expect.stringMatching(/^manual_/u),
      test: true,
      deliveredDestinations: [{ kind: "device-route", id: route.id, name: "Private" }],
      unavailableDestinations: []
    });
    await vi.waitFor(() => expect(play).toHaveBeenCalledTimes(1));
    expect(play).toHaveBeenCalledWith(expect.objectContaining({
      documentId: alert.id, destinations: [{ deviceId: "test-device", routeIds: [route.id] }]
    }));
    expect((await fetch(`${address}/management/settings/backup-summary`, { headers }).then(response => response.json()))).toMatchObject({
      state: "blocked-live",
      blockers: [expect.objectContaining({ cause: expect.stringContaining("current playback") })]
    });
    devicePlayback.resolve({ failedRouteIds: [] });
    await vi.waitFor(() => expect(composition!.playbackCoordinator.getSnapshot().current).toBeNull());
    const routeTest = deferred<void>();
    testOutput.mockImplementationOnce(() => routeTest.promise);
    const testing = fetch(`${address}/audio/routes/${route.id}/test`, { method: "POST", headers, body: "{}" });
    await vi.waitFor(() => expect(testOutput).toHaveBeenCalledTimes(2));
    expect((await fetch(`${address}/management/settings/backup-summary`, { headers }).then(response => response.json()))).toMatchObject({
      state: "blocked-live",
      blockers: [expect.objectContaining({ cause: expect.stringContaining("event intake") })]
    });
    routeTest.resolve();
    expect((await testing).status).toBe(200);
    expect((await fetch(`${address}/management/settings/backup-summary`, { headers }).then(response => response.json()))).toMatchObject({
      state: "ready",
      blockers: []
    });
    await composition.close();
    expect(closeAudio).toHaveBeenCalledTimes(1);
    composition = await createRuntimeAppComposition({
      ...options,
      audioDeviceHost: {
        listOutputDevices: async () => [{ deviceId: "replacement-device", label: "Test output" }],
        testOutput
      }
    });
    const restartedAddress = await composition.app.listen({ host: "127.0.0.1", port: 0 });
    const restartedSession = await composition.app.inject({ method: "POST", url: "/auth/management/sessions" });
    const status = await fetch(`${restartedAddress}/audio/status`, { headers: managementAuthHeaders(restartedSession) });
    expect(await status.json()).toMatchObject({ capability: { available: true, reason: null }, routes: [{
      state: "ready", automaticBindingState: "rebound",
      route: { id: route.id, name: "Private", deviceId: "replacement-device", deviceLabel: "Test output", autoFollowDeviceName: true }
    }] });
  } finally {
    devicePlayback.resolve({ failedRouteIds: [] });
    await composition?.close();
    await rm(testRoot, { recursive: true, force: true });
  }
});

it("keeps the old audio binding unavailable when startup reconciliation cannot persist", async () => {
  const testRoot = await mkdtemp(join(tmpdir(), "stream-jams-audio-rebind-failure-"));
  let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;
  const options = {
    homeDirectory: testRoot,
    webBuildDirectory: await createWebBuildFixture(testRoot),
    configStore: new StaticConfigStore(createConfig(testRoot)),
    environment: {},
    secretStore: new TestSecretStore(),
    scheduleRecurring: () => ({ scheduled: true }),
    cancelRecurring: () => {}
  };
  try {
    composition = await createRuntimeAppComposition({
      ...options,
      audioDeviceHost: {
        listOutputDevices: async () => [{ deviceId: "old-device", label: "Headphones" }],
        testOutput: async () => {}
      }
    });
    const session = await composition.app.inject({ method: "POST", url: "/auth/management/sessions" });
    const created = await composition.app.inject({
      method: "POST",
      url: "/audio/routes",
      headers: managementAuthHeaders(session),
      payload: { name: "Private", deviceId: "old-device", autoFollowDeviceName: true }
    });
    const route = created.json() as { readonly id: string };
    composition.database.connection.exec("CREATE TRIGGER fail_startup_rebind BEFORE UPDATE ON audio_output_routes BEGIN SELECT RAISE(ABORT, 'save failed'); END");
    await composition.close();

    composition = await createRuntimeAppComposition({
      ...options,
      audioDeviceHost: {
        listOutputDevices: async () => [{ deviceId: "new-device", label: "Headphones" }],
        testOutput: async () => {}
      }
    });
    const restartedSession = await composition.app.inject({ method: "POST", url: "/auth/management/sessions" });
    const status = await composition.app.inject({
      method: "GET",
      url: "/audio/status",
      headers: managementAuthHeaders(restartedSession)
    });
    expect(status.json()).toMatchObject({ routes: [{
      state: "missing-device",
      route: { id: route.id, deviceId: "old-device", deviceLabel: "Headphones", autoFollowDeviceName: true }
    }] });
  } finally {
    await composition?.close();
    await rm(testRoot, { recursive: true, force: true });
  }
});

it.each([false, true])("configures desktop visuals without playback, preserving service on transport failure=%s", async (fails) => {
  const testRoot = await mkdtemp(join(tmpdir(), "stream-jams-desktop-visual-runtime-"));
  let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;
  const transport: DesktopOverlayTransport = {
    configure: vi.fn(async () => { if (fails) throw new Error("desktop unavailable"); }), syncModule: vi.fn(async () => {}), prepare: vi.fn(async () => "ready" as const),
    start: vi.fn(async () => {}), stop: vi.fn(async () => {}), retry: vi.fn(async () => {}), close: vi.fn(async () => {}),
    getStatus: vi.fn(async () => ({
      available: true as const,
      displays: [{ id: "replacement-monitor", label: "VG27A", bounds: { x: 0, y: 0, width: 2560, height: 1440 }, scaleFactor: 1 }],
      state: "disabled" as const,
      message: null
    }))
  };
  try {
    const options = { homeDirectory: testRoot, webBuildDirectory: await createWebBuildFixture(testRoot),
      configStore: new StaticConfigStore(createConfig(testRoot)), environment: {}, secretStore: new TestSecretStore(),
      scheduleRecurring: () => ({ scheduled: true }), cancelRecurring: () => {}, desktopOverlayTransport: transport };
    composition = await createRuntimeAppComposition(options);
    expect(transport.configure).toHaveBeenCalledWith(expect.objectContaining({ kind: "desktop", enabled: false, displayId: null }));
    const session = await composition.app.inject({ method: "POST", url: "/auth/management/sessions" });
    const surfaces = await composition.app.inject({ method: "GET", url: "/overlay-surfaces", headers: managementAuthHeaders(session) });
    expect(surfaces.statusCode).toBe(200);
    expect(surfaces.json()).toMatchObject({ surfaces: expect.arrayContaining([expect.objectContaining({ id: "desktop:primary" })]) });
    const saved = { id: "desktop:primary", kind: "desktop", enabled: true, displayId: "old-monitor", displayLabel: "VG27A", autoFollowDisplayName: true, opacity: 0.7, layers: [] };
    composition.database.connection.prepare("UPDATE overlay_surfaces SET configuration_json = ? WHERE id = 'desktop:primary'").run(JSON.stringify(saved));
    await composition.close();
    composition = await createRuntimeAppComposition(options);
    expect(transport.configure).toHaveBeenLastCalledWith({
      ...saved,
      displayId: "replacement-monitor",
      layers: [
        { moduleId: "alerts", visible: false },
        { moduleId: "screen-effects", visible: false },
        { moduleId: "timers", visible: false },
        { moduleId: "music", visible: false },
        { moduleId: "videos", visible: false },
        { moduleId: "data-overlays", visible: false }
      ]
    });
    expect(transport.prepare).not.toHaveBeenCalled();
    expect(transport.start).not.toHaveBeenCalled();
  } finally {
    await composition?.close();
    await rm(testRoot, { recursive: true, force: true });
  }
  expect(transport.close).toHaveBeenCalledTimes(2);
});

it("clears the desktop timer snapshot before closing its shared transport", async () => {
  const testRoot = await mkdtemp(join(tmpdir(), "stream-jams-desktop-timer-shutdown-"));
  let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;
  let closed = false;
  const calls: string[] = [];
  const transport: DesktopOverlayTransport = {
    configure: vi.fn(async () => {}),
    syncModule: vi.fn(async input => {
      calls.push(input.presentation === null ? "sync:clear" : "sync:timer");
      if (closed) throw new Error("overlay transport is closed");
    }),
    prepare: vi.fn(async () => "ready" as const),
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    retry: vi.fn(async () => {}),
    close: vi.fn(async () => {
      calls.push("close");
      closed = true;
    }),
    getStatus: vi.fn(async () => ({
      available: true as const,
      displays: [{ id: "monitor", label: "Test monitor", bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }],
      state: "ready" as const,
      message: null
    }))
  };
  try {
    composition = await createRuntimeAppComposition({
      homeDirectory: testRoot,
      webBuildDirectory: await createWebBuildFixture(testRoot),
      configStore: new StaticConfigStore(createConfig(testRoot)),
      environment: {},
      secretStore: new TestSecretStore(),
      scheduleRecurring: () => ({ scheduled: true }),
      cancelRecurring: () => {},
      desktopOverlayTransport: transport
    });
    const saved = composition.timerManagementService.createDefinition({
      label: "Cat paws",
      durationMs: 300_000,
      iconAssetId: null,
      startAudioAssetId: null,
      endAudioAssetId: null,
      outputs: { browserSource: false, deviceRouteIds: [] }
    });
    await composition.timerRuntimeCoordinator.start(saved.id);
    await vi.waitFor(() => expect(transport.syncModule).toHaveBeenCalled());

    await expect(composition.close()).resolves.toBeUndefined();
    composition = undefined;
    expect(calls.at(-2)).toBe("sync:clear");
    expect(calls.at(-1)).toBe("close");
  } finally {
    await composition?.close().catch(() => undefined);
    await rm(testRoot, { recursive: true, force: true });
  }
});

it("blocks backup restore while timers are running or paused, then permits restore after Stop", async () => {
  const testRoot = await mkdtemp(join(tmpdir(), "stream-jams-timer-restore-"));
  const composition = await createRuntimeAppComposition({
    homeDirectory: testRoot,
    webBuildDirectory: await createWebBuildFixture(testRoot),
    configStore: new StaticConfigStore(createConfig(testRoot)),
    environment: {}, secretStore: new TestSecretStore(),
    scheduleRecurring: () => ({ scheduled: true }), cancelRecurring: () => {}
  });
  try {
    composition.database.connection.prepare("INSERT INTO alert_collections (id, name, enabled) VALUES (?, ?, ?)").run("restore-set", "Restore test", 1);
    const saved = composition.timerManagementService.createDefinition({ label: "Timer", durationMs: 300_000, iconAssetId: null,
      startAudioAssetId: null, endAudioAssetId: null, outputs: { browserSource: false, deviceRouteIds: [] } });
    const headers = managementAuthHeaders(await composition.app.inject({ method: "POST", url: "/auth/management/sessions" }));
    const exported = await composition.app.inject({ method: "GET", url: "/management/settings/backup", headers });
    const summary = await composition.app.inject({ method: "GET", url: "/management/settings/backup-summary", headers });
    expect(exported.statusCode, summary.body).toBe(200);
    const archive = exported.json() as ConfigurationBackupArchive;
    const preflight = async () => composition.app.inject({ method: "POST", url: "/management/settings/backup/preflight", headers, payload: archive });
    const initial = (await preflight()).json() as { archiveId: string; state: string };
    expect(initial.state).toBe("valid");
    await composition.timerRuntimeCoordinator.start(saved.id);
    expect((await preflight()).json()).toMatchObject({ state: "blocked-live", runtime: { playbackActive: true } });
    await composition.timerRuntimeCoordinator.pause(saved.id);
    expect((await preflight()).json()).toMatchObject({ state: "blocked-live", runtime: { playbackActive: true } });
    const restore = () => composition.app.inject({ method: "POST", url: "/management/settings/backup/restore", headers,
      payload: { archive, archiveId: initial.archiveId, confirmation: "RESTORE", regenerateRouteKeys: true } });
    const blocked = await restore();
    expect(blocked.statusCode, blocked.body).toBe(409);
    expect(composition.timerRuntimeCoordinator.getState(saved.id)?.status).toBe("paused");
    await composition.timerRuntimeCoordinator.stop(saved.id);
    expect((await preflight()).json()).toMatchObject({ state: "valid", runtime: { playbackActive: false } });
    const restored = await restore();
    expect(restored.statusCode, restored.body).toBe(200);
    expect(composition.timerRuntimeCoordinator.listStates()).toEqual([]);
  } finally {
    await composition.close();
    await rm(testRoot, { recursive: true, force: true });
  }
});

it("restores timer definitions and active runs paused after a runtime restart", async () => {
  const testRoot = await mkdtemp(join(tmpdir(), "stream-jams-timer-runtime-"));
  let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;
  const options = {
    homeDirectory: testRoot,
    webBuildDirectory: await createWebBuildFixture(testRoot),
    configStore: new StaticConfigStore(createConfig(testRoot)),
    environment: {},
    secretStore: new TestSecretStore(),
    scheduleRecurring: () => ({ scheduled: true }),
    cancelRecurring: () => {}
  };
  try {
    composition = await createRuntimeAppComposition(options);
    const saved = composition.timerManagementService.createDefinition({
      label: "Cat paws",
      durationMs: 300_000,
      iconAssetId: null,
      startAudioAssetId: null,
      endAudioAssetId: null,
      outputs: { browserSource: false, deviceRouteIds: [] }
    });
    await composition.timerRuntimeCoordinator.start(saved.id);
    expect(composition.timerRuntimeCoordinator.getState(saved.id)?.status).toBe("running");

    await composition.close();
    composition = await createRuntimeAppComposition(options);
    expect(composition.timerManagementService.getDefinition(saved.id)).toMatchObject({ label: "Cat paws", durationMs: 300_000 });
    expect(composition.timerRuntimeCoordinator.listStates()).toEqual([expect.objectContaining({ definitionId: saved.id, status: "paused" })]);
    const restored = composition.timerRuntimeCoordinator.getState(saved.id);
    if (restored?.status !== "paused") throw new Error("Expected paused timer recovery");
    expect(restored.remainingMs).toBeGreaterThan(290_000);
    expect(restored.remainingMs).toBeLessThanOrEqual(300_000);
  } finally {
    await composition?.close();
    await rm(testRoot, { recursive: true, force: true });
  }
});

it("applies persisted module mute before wiring the desktop transport for device playback", async () => {
  const testRoot = await mkdtemp(join(tmpdir(), "stream-jams-desktop-audio-runtime-"));
  let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;
  const calls: string[] = [];
  const transport: DesktopAudioTransport = {
    listOutputDevices: vi.fn(async () => { calls.push("devices"); return [{ deviceId: "test-device", label: "Test output" }]; }),
    testOutput: vi.fn(async () => {}),
    play: vi.fn<DesktopAudioTransport["play"]>(async () => { calls.push("play"); return { failedRouteIds: [] }; }),
    prepare: vi.fn(async () => { calls.push("prepare"); return { start: async () => { calls.push("start"); return { failedRouteIds: [] }; } }; }),
    stop: vi.fn(async () => {}),
    setMuted: vi.fn(async muted => { calls.push(`mute:${String(muted)}`); }),
    setModuleMutes: vi.fn(async state => { calls.push(`modules:${String(state.alerts)}:${String(state["screen-effects"])}`); }),
    retry: vi.fn(async () => { calls.push("retry"); }),
    close: vi.fn(async () => { calls.push("close"); })
  };
  try {
    const config = createConfig(testRoot);
    composition = await createRuntimeAppComposition({
      homeDirectory: testRoot,
      webBuildDirectory: await createWebBuildFixture(testRoot),
      configStore: new StaticConfigStore({ ...config, playback: { ...config.playback, muted: false, moduleMutes: { alerts: true, "screen-effects": false } } }),
      environment: {},
      secretStore: new TestSecretStore(),
      scheduleRecurring: () => ({ scheduled: true }),
      cancelRecurring: () => {},
      desktopAudioTransport: transport
    });
    // No saved route yet, so startup has nothing to rebind and does not enumerate devices.
    expect(calls).toEqual(["mute:false", "modules:true:false"]);

    await mkdir(join(testRoot, "assets", "audio"), { recursive: true });
    await writeFile(join(testRoot, "assets", "audio", "tone.mp3"), Buffer.from([1, 2, 3]));
    composition.database.connection.prepare("INSERT INTO asset_metadata VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run("tone", "tone.mp3", "audio", "audio/mpeg", 3, `sha256:${createHash("sha256").update(Buffer.from([1, 2, 3])).digest("hex")}`, "audio/tone.mp3", null);
    const session = await composition.app.inject({ method: "POST", url: "/auth/management/sessions" });
    const headers = managementAuthHeaders(session);
    const created = await composition.app.inject({
      method: "POST",
      url: "/audio/routes",
      headers,
      payload: { name: "Private", deviceId: "test-device" }
    });
    expect(created.statusCode, created.body).toBe(201);
    const route = created.json() as { id: string };

    await composition.localMediaService.runAdmission(async () => {
      await composition!.localMediaService.captureAdmission(["tone"]);
      composition!.playbackCoordinator.enqueueResolvedTest({
      sourceEvent: {
        id: "device-only-event", providerId: "twitch", sourcePlatform: "twitch", ingestProvider: "twitch",
        occurredAt: "2026-09-07T00:00:00.000Z", type: "cheer", amount: 100,
        actor: { id: "viewer", displayName: "Viewer" }, message: null, metadata: {}
      },
      alerts: [],
      audio: [{
        documentId: "document", durationMs: 3_000,
        outputs: { browserSource: false, deviceRouteIds: [route.id] },
        layers: [{ sourceKind: "audio", layerId: "sound", assetId: "tone", volume: 0.5 }]
      }]
      });
    });

    await vi.waitFor(() => expect(calls).toContain("start"));
    expect(transport.prepare).toHaveBeenCalledWith(expect.objectContaining({
      batch: expect.objectContaining({ playbackId: expect.any(String), muted: true }),
      assets: [{ assetId: "tone", grant: expect.objectContaining({ handle: expect.stringMatching(/^med_[\w-]{43}$/), snapshot: expect.objectContaining({ assetId: "tone", mimeType: "audio/mpeg", sizeBytes: 3 }) }) }],
      deadlineMs: expect.any(Number),
      startDeadlineMs: expect.any(Number)
    }));
    expect(transport.play).not.toHaveBeenCalled();
    expect(calls).toEqual(["mute:false", "modules:true:false", "devices", "devices", "prepare", "start"]);
    expect((await composition.app.inject({ method: "POST", url: "/audio/retry", headers })).statusCode).toBe(204);
    expect(transport.retry).toHaveBeenCalledTimes(1);
  } finally {
    await composition?.close();
    await rm(testRoot, { recursive: true, force: true });
  }
  expect(transport.close).toHaveBeenCalledTimes(1);
});

const runtimeCatalog: TwitchCustomRewardCatalog = {
  rewards: [
    {
      id: "reward-runtime",
      title: "Hydrate",
      prompt: "Drink water",
      cost: 500,
      backgroundColor: "#00AAFF",
      isUserInputRequired: false,
      isEnabled: true,
      isPaused: false,
      isInStock: true
    }
  ]
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

class RuntimeTwitchOAuthClient implements TwitchApiClient {
  async startDeviceAuthorization() {
    return {
      deviceCode: "device-code-1",
      userCode: "ABCD-EFGH",
      verificationUri: "https://www.twitch.tv/activate",
      expiresIn: 600,
      interval: 5
    };
  }

  async pollDeviceAuthorization() {
    return {
      status: "granted" as const,
      grant: {
        accessToken: "access-token-1",
        refreshToken: "refresh-token-1",
        expiresIn: 14_400,
        scopes: ["channel:read:redemptions"],
        tokenType: "bearer" as const
      }
    };
  }

  async refreshUserToken(): Promise<TwitchTokenGrant> {
    throw new Error("refresh should not be called");
  }

  async validateToken(): Promise<TwitchValidatedToken> {
    return {
      clientId: "test-client",
      login: "streamer",
      scopes: ["channel:read:redemptions"],
      userId: "broadcaster-1",
      expiresIn: 14_000
    };
  }

  async getCurrentUser(): Promise<TwitchCurrentUser> {
    return {
      id: "broadcaster-1",
      login: "streamer",
      displayName: "Streamer"
    };
  }
}

class RuntimeTwitchRewardClient implements TwitchRewardApiClient {
  readonly requests: Parameters<TwitchRewardApiClient["getCustomRewards"]>[0][] = [];

  async getCustomRewards(input: Parameters<TwitchRewardApiClient["getCustomRewards"]>[0]) {
    this.requests.push(input);
    return runtimeCatalog;
  }
}

class RuntimeTwitchEventSubApiClient implements TwitchEventSubApiClient {
  async createSubscription(): Promise<TwitchEventSubCreateSubscriptionResult> {
    throw new Error("EventSub subscriptions must not be created in this test");
  }
}

class StaticConfigStore implements ConfigStore {
  constructor(private config: AppConfig) {}

  async readConfig(): Promise<AppConfig> {
    return this.config;
  }

  async updateConfig(patch: AppConfigUpdate): Promise<AppConfig> {
    this.config = {
      desktop: { ...this.config.desktop, ...patch.desktop },
      server: {
        host: patch.server?.host ?? this.config.server.host,
        port: patch.server?.port ?? this.config.server.port
      },
      storage: {
        dataDirectory: patch.storage?.dataDirectory ?? this.config.storage.dataDirectory,
        assetDirectory: patch.storage?.assetDirectory ?? this.config.storage.assetDirectory
      },
      logging: {
        level: patch.logging?.level ?? this.config.logging.level,
        rollover: patch.logging?.rollover ?? this.config.logging.rollover,
        retentionHours: patch.logging?.retentionHours ?? this.config.logging.retentionHours
      },
      playback: {
        ...(patch.playback?.moduleMutes === undefined && this.config.playback.moduleMutes === undefined ? {} : { moduleMutes: patch.playback?.moduleMutes ?? this.config.playback.moduleMutes! }),
        paused: patch.playback?.paused ?? this.config.playback.paused,
        muted: patch.playback?.muted ?? this.config.playback.muted,
        doNotDisturb: patch.playback?.doNotDisturb ?? this.config.playback.doNotDisturb
      }
    };
    return this.config;
  }
}

class TestSecretStore implements SecretStore {
  readonly values = new Map<string, string>();

  async setSecret(ref: SecretRef, value: string): Promise<void> {
    this.values.set(secretRefKey(ref), value);
  }

  async getSecret(ref: SecretRef): Promise<string | null> {
    return this.values.get(secretRefKey(ref)) ?? null;
  }

  async deleteSecret(ref: SecretRef): Promise<void> {
    this.values.delete(secretRefKey(ref));
  }
}

function secretRefKey(ref: SecretRef): string {
  return `${ref.namespace}:${ref.accountId}:${ref.name}`;
}

async function createWebBuildFixture(testRoot: string): Promise<string> {
  const webBuildDirectory = join(testRoot, "web-dist");
  await mkdir(join(webBuildDirectory, ".vite"), { recursive: true });
  await mkdir(join(webBuildDirectory, "assets"), { recursive: true });
  await writeFile(join(webBuildDirectory, "assets", "index.js"), "", "utf8");
  await writeFile(join(webBuildDirectory, "assets", "index.css"), "", "utf8");
  await writeFile(
    join(webBuildDirectory, ".vite", "manifest.json"),
    JSON.stringify({ "index.html": { file: "assets/index.js", isEntry: true, css: ["assets/index.css"] } }),
    "utf8"
  );
  return webBuildDirectory;
}

function createConfig(testRoot: string): AppConfig {
  return {
    desktop: { closeToTray: true, gpuAcceleration: true },
    server: { host: "127.0.0.1", port: 39_187 },
    storage: { dataDirectory: join(testRoot, "data"), assetDirectory: join(testRoot, "assets") },
    logging: { level: "INFO", rollover: "hourly", retentionHours: 48 },
    playback: { paused: false, muted: false, doNotDisturb: false }
  };
}

function managementAuthHeaders(response: { json(): unknown }): {
  readonly authorization: string;
  readonly "x-stream-jams-csrf": string;
} {
  const session = response.json() as { readonly id: string; readonly csrfToken: string };
  return {
    authorization: `Bearer ${session.id}`,
    "x-stream-jams-csrf": session.csrfToken
  };
}

function createAdvancingClock() {
  let nowMs = Date.parse("2026-08-27T12:00:00.000Z");
  return {
    advance(milliseconds: number) {
      nowMs += milliseconds;
    },
    read: () => new Date(nowMs)
  };
}


it("notifies the desktop and advances Effects after persisted policy delivery fails", async () => {
  const testRoot = await mkdtemp(join(tmpdir(), "stream-jams-mute-failure-"));
  let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;
  let failMute = false;
  const notified = vi.fn();
  const configStore = new StaticConfigStore(createConfig(testRoot));
  const transport: DesktopAudioTransport = {
    listOutputDevices: async () => [], testOutput: async () => {},
    play: async () => ({ failedRouteIds: [] }), stop: async () => {},
    setMuted: async () => {},
    setModuleMutes: async () => { if (failMute) throw new Error("device mute delivery failed"); },
    retry: async () => {}, close: async () => {}
  };
  try {
    composition = await createRuntimeAppComposition({
      homeDirectory: testRoot, webBuildDirectory: await createWebBuildFixture(testRoot), configStore,
      environment: {}, secretStore: new TestSecretStore(), scheduleRecurring: () => ({ scheduled: true }), cancelRecurring: () => {},
      desktopAudioTransport: transport, desktopHost: { onConfigChanged: () => {}, onPlaybackStateChanged: notified }
    });
    const advanceEffects = vi.spyOn(composition.effectPlaybackCoordinator, "startNext");
    failMute = true;
    const moduleMutes = { alerts: true, "screen-effects": false };
    await composition.playbackOperationsService.setModulesMuted(["alerts"], true);
    expect((await configStore.readConfig()).playback.moduleMutes).toEqual(moduleMutes);
    expect(composition.playbackOperationsService.getModuleMuteState()).toEqual(moduleMutes);
    expect(composition.playbackOperationsService.getMuteOutputStatus().status).toBe("failed");
    expect(advanceEffects).toHaveBeenCalledOnce();
    expect(notified).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ moduleMutes, muted: false }));
  } finally {
    await composition?.close();
    await rm(testRoot, { recursive: true, force: true });
  }
});

it("constructs durable Data output with scoped image access, initial WS snapshot and committed live refresh", async () => {
  const root = await mkdtemp(join(tmpdir(), "stream-jams-data-runtime-"));
  let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;
  let socket: Awaited<ReturnType<Awaited<ReturnType<typeof createRuntimeAppComposition>>["app"]["injectWS"]>> | undefined;
  try {
    composition = await createRuntimeAppComposition({ homeDirectory: root, webBuildDirectory: await createWebBuildFixture(root),
      configStore: new StaticConfigStore(createConfig(root)), environment: {}, secretStore: new TestSecretStore(), scheduleRecurring: () => ({}), cancelRecurring: () => {} });
    const app = composition.app;
    const headers = managementAuthHeaders(await app.inject({ method: "POST", url: "/auth/management/sessions" }));
    const value = composition.dataOverlayService.createValue({ name: "Private count", kind: "integer", resetDefault: 1, resetGroupId: null }).values[0]!;
    await mkdir(join(root, "assets"), { recursive: true });
    await writeFile(join(root, "assets", "data.png"), "png");
    const assets = new SqliteAssetRepository(composition.database.connection);
    const asset = { id: "data-image", originalFileName: "image.png", mediaType: "image" as const, mimeType: "image/png", sizeBytes: 3,
      checksum: `sha256:${createHash("sha256").update("png").digest("hex")}`, storagePath: "data.png", durationMs: null };
    await assets.save(asset); await assets.save({ ...asset, id: "unrelated-image" });
    composition.dataOverlayService.createCanvas({ name: "Private canvas", enabled: true, order: 0, targetProfileId: "landscape", outputs: { browser: true, desktop: true }, elements: [
      { id: "label", kind: "text", order: 0, x: 0, y: 0, width: 100, height: 40, visible: true, stalePolicy: "retain-last", binding: { kind: "value", valueId: value.id }, literalText: "", format: { prefix: "", suffix: "", thousandsSeparator: false, overflow: "wrap" }, style: { color: "#FFFFFFFF", fontSizePx: 24, fontWeight: 400, align: "left" } },
      { id: "picture", kind: "image", order: 1, x: 100, y: 0, width: 40, height: 40, visible: true, stalePolicy: "retain-last", assetId: asset.id, fit: "contain" }
    ] });
    const key = await composition.overlayAccessService.createKey({ overlayId: "default", moduleId: "data-overlays", purpose: "live", scope: "module", targetProfileId: "landscape" });
    const url = `/overlay/modules/data-overlays/live/${key.rawKey}`;
    expect((await app.inject({ url: `${url}/composition?profile=landscape` })).json()).toMatchObject({ modules: [] });
    expect((await app.inject({ method: "PATCH", url: "/overlay-modules/data-overlays/enabled", headers, payload: { enabled: true } })).statusCode).toBe(200);
    const initial = (await app.inject({ url: `${url}/composition?profile=landscape` })).json();
    expect(initial.modules[0].presentation.projection.canvases[0].elements[0].text).toBe("1");
    expect(JSON.stringify(initial)).not.toContain("Private count");
    expect((await app.inject({ url: `${url}/assets/data-image?profile=landscape` })).statusCode).toBe(200);
    expect((await app.inject({ url: `${url}/assets/unrelated-image?profile=landscape` })).statusCode).toBe(404);
    expect((await app.inject({ url: `${url}/assets/data-image?profile=vertical` })).statusCode).toBe(401);
    const messages: Array<{ type: string; composition?: typeof initial }> = [];
    socket = await app.injectWS(`/overlay/ws/modules/data-overlays/live/${key.rawKey}?profile=landscape`, {}, { onInit: ws => ws.on("message", bytes => messages.push(JSON.parse(bytes.toString()))) });
    await vi.waitFor(() => expect(messages.some(message => message.type === "overlay.composition")).toBe(true));
    const before = messages.filter(message => message.type === "overlay.composition").length;
    composition.dataOverlayService.commandValue(value.id, { action: "add", amount: 2 });
    await vi.waitFor(() => expect(messages.filter(message => message.type === "overlay.composition").length).toBeGreaterThan(before));
    const latest = messages.filter(message => message.type === "overlay.composition").at(-1)!.composition;
    expect(latest.modules[0].presentation.projection.canvases[0].elements[0].text).toBe("3");
    await composition.playbackOperationsService.setSafety({ paused: true });
    await vi.waitFor(() => expect(messages.filter(message => message.type === "overlay.composition").at(-1)!.composition.modules[0].presentation.projection.canvases).toEqual([]));
    expect(composition.dataOverlayService.getState().values[0]?.content).toBe(3);
  } finally { socket?.terminate(); await composition?.close(); await rm(root, { recursive: true, force: true }); }
});

it("switches Videos outputs to the desktop mirror while the desktop player is available", async () => {
  const testRoot = await mkdtemp(join(tmpdir(), "stream-jams-video-mirror-runtime-"));
  let composition: Awaited<ReturnType<typeof createRuntimeAppComposition>> | undefined;
  const listeners = new Set<(event: import("@stream-jams/core/videos").DesktopVideoEvent) => void>();
  const sent: import("@stream-jams/core/videos").DesktopVideoCommand[] = [];
  const transport: import("@stream-jams/core/videos").DesktopVideoTransport = {
    available: false,
    send: command => { sent.push(command); },
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }
  };
  try {
    composition = await createRuntimeAppComposition({ homeDirectory: testRoot, webBuildDirectory: await createWebBuildFixture(testRoot),
      configStore: new StaticConfigStore(createConfig(testRoot)), environment: {}, secretStore: new TestSecretStore(),
      scheduleRecurring: () => ({ scheduled: true }), cancelRecurring: () => {}, desktopVideoTransport: transport });
    const session = await composition.app.inject({ method: "POST", url: "/auth/management/sessions" });
    const queue = async () => (await composition!.app.inject({ method: "GET", url: "/videos/live", headers: managementAuthHeaders(session) })).json() as { mirror: { available: boolean } };
    expect((await queue()).mirror).toEqual({ available: false });
    expect(sent).toEqual([]);
    for (const listener of listeners) listener({ type: "status", available: true });
    expect((await queue()).mirror).toEqual({ available: true });
    await vi.waitFor(() => expect(sent.filter(command => command.type === "set-output").map(command => command.purpose)).toEqual(["live"]));
    for (const listener of listeners) listener({ type: "status", available: false });
    expect((await queue()).mirror).toEqual({ available: false });
  } finally {
    await composition?.close();
    await rm(testRoot, { recursive: true, force: true });
  }
  expect(listeners.size).toBe(0);
});
