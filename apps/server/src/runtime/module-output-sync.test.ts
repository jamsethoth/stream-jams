import type { OverlayCompositionService, OverlayModuleConfig } from "@stream-jams/core";
import { describe, expect, it, vi } from "vitest";
import { ModuleOutputSync, selectModuleOutputClients, type ModuleOutputRegistration } from "./module-output-sync.js";

type Client = Parameters<typeof selectModuleOutputClients>[0][number];
const client = (id: string, overrides: Partial<Client> = {}): Client => ({
  id, overlayId: `overlay-${id}`, moduleId: null, purpose: "live", scope: "unified", ...overrides
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(accept => { resolve = accept; });
  return { promise, resolve };
}

function setup(modules: readonly ModuleOutputRegistration[], clients: readonly Client[]) {
  const delivered: string[] = [];
  const events: string[] = [];
  const tracked: unknown[] = [];
  const compositions = {
    resolveModuleOutput: vi.fn(async (request: { moduleId: string; overlayId: string }) => { events.push(`resolve:${request.overlayId}`); return { kind: "module", ...request }; }),
    resolveUnifiedOutput: vi.fn(async (request: { overlayId: string; enabledModuleIds: readonly string[] }) => { events.push(`resolve:${request.overlayId}`); return { kind: "unified", ...request }; })
  };
  const sync = new ModuleOutputSync({
    clients: () => clients,
    compositions: compositions as unknown as OverlayCompositionService,
    unifiedModuleIds: () => ["timers", "music"],
    reserveDelivery: clientId => {
      events.push(`reserve:${clientId}`);
      return () => { delivered.push(clientId); };
    },
    track: async work => {
      try { await work(); } catch (error) { tracked.push(error); throw error; }
    },
    modules
  });
  return { sync, delivered, events, tracked, compositions };
}

const registration = (moduleId: string, overrides: Partial<ModuleOutputRegistration> = {}): ModuleOutputRegistration => ({
  moduleId, ordering: "serialize", afterCommit: async () => {}, ...overrides
});

describe("selectModuleOutputClients", () => {
  const clients = [
    client("unified-live"),
    client("timers-live", { scope: "module", moduleId: "timers" }),
    client("music-live", { scope: "module", moduleId: "music" }),
    client("unified-test", { purpose: "test" }),
    client("timers-test", { scope: "module", moduleId: "timers", purpose: "test" })
  ];

  it("selects live unified sources and the module's own live sources", () => {
    expect(selectModuleOutputClients(clients, "timers").map(entry => entry.id)).toEqual(["unified-live", "timers-live"]);
  });

  it("adds test sources only when asked", () => {
    expect(selectModuleOutputClients(clients, "timers", true).map(entry => entry.id)).toEqual(["unified-live", "timers-live", "unified-test", "timers-test"]);
  });
});

describe("ModuleOutputSync", () => {
  it("resolves module sources with their target profile and unified sources with the enabled modules, then syncs the desktop", async () => {
    const syncDesktop = vi.fn(async () => {});
    const { sync, delivered, events, compositions } = setup([registration("timers", { syncDesktop })], [
      client("unified"),
      client("module", { scope: "module", moduleId: "timers", targetProfileId: "vertical" }),
      client("other", { scope: "module", moduleId: "music" })
    ]);
    await sync.sync("timers");
    expect(compositions.resolveModuleOutput).toHaveBeenCalledWith({ moduleId: "timers", overlayId: "overlay-module", purpose: "live", targetProfileId: "vertical" });
    expect(compositions.resolveUnifiedOutput).toHaveBeenCalledWith({ overlayId: "overlay-unified", purpose: "live", enabledModuleIds: ["timers", "music"] });
    expect(delivered.sort()).toEqual(["module", "unified"]);
    expect(syncDesktop).toHaveBeenCalledOnce();
    // Each delivery slot is reserved before its resolve starts, so a slower older resolve cannot overwrite a newer one.
    for (const id of ["unified", "module"]) expect(events.indexOf(`reserve:${id}`)).toBeLessThan(events.indexOf(`resolve:overlay-${id}`));
  });

  it("serializes: a second sync waits for the first, and every request runs", async () => {
    const gate = deferred();
    const order: string[] = [];
    let runs = 0;
    const { sync } = setup([registration("timers", { syncDesktop: async () => {
      runs += 1;
      const run = runs;
      order.push(`start-${run}`);
      if (run === 1) await gate.promise;
      order.push(`end-${run}`);
    } })], []);
    const first = sync.sync("timers");
    const second = sync.sync("timers");
    const third = sync.sync("timers");
    await vi.waitFor(() => expect(order).toEqual(["start-1"]));
    gate.resolve();
    await Promise.all([first, second, third]);
    expect(order).toEqual(["start-1", "end-1", "start-2", "end-2", "start-3", "end-3"]);
  });

  it("keeps a serialized lane running after a failed sync and returns the failure to its caller", async () => {
    let runs = 0;
    const { sync, tracked } = setup([registration("videos", { syncDesktop: async () => {
      runs += 1;
      if (runs === 1) throw new Error("desktop renderer unavailable");
    } })], []);
    const failed = sync.sync("videos");
    const next = sync.sync("videos");
    await expect(failed).rejects.toThrow("desktop renderer unavailable");
    await expect(next).resolves.toBeUndefined();
    expect(runs).toBe(2);
    expect(tracked).toHaveLength(1);
  });

  it("coalesces: a burst during a run collapses into one follow-up run that keeps any test-source request", async () => {
    const gate = deferred();
    const includeTest: boolean[] = [];
    const clients = [client("live"), client("test", { purpose: "test" })];
    const { sync, delivered } = setup([registration("music", { ordering: "coalesce", syncDesktop: async () => {
      includeTest.push(delivered.includes("test"));
      delivered.length = 0;
      if (includeTest.length === 1) await gate.promise;
    } })], clients);
    const first = sync.sync("music");
    await vi.waitFor(() => expect(includeTest).toHaveLength(1));
    const burst = Array.from({ length: 10_000 }, (_, index) => sync.sync("music", { includeTest: index === 7 }));
    expect(new Set(burst).size).toBe(1);
    gate.resolve();
    await Promise.all([first, ...burst]);
    expect(includeTest).toEqual([false, true]);
  });

  it("passes a failed follow-up run to every coalesced caller, then runs again on the next request", async () => {
    const gate = deferred();
    let runs = 0;
    const { sync } = setup([registration("music", { ordering: "coalesce", syncDesktop: async () => {
      runs += 1;
      if (runs === 1) await gate.promise;
      if (runs === 2) throw new Error("planned failure");
    } })], []);
    const first = sync.sync("music");
    await vi.waitFor(() => expect(runs).toBe(1));
    const followUps = [sync.sync("music"), sync.sync("music")];
    gate.resolve();
    await first;
    for (const followUp of followUps) await expect(followUp).rejects.toThrow("planned failure");
    await sync.sync("music");
    expect(runs).toBe(3);
  });

  it("skips stale delivery when the module version moves during a run", async () => {
    let version = 1;
    const syncDesktop = vi.fn(async () => {});
    const { sync, delivered, compositions } = setup([registration("music", { ordering: "coalesce", version: () => version, syncDesktop })], [client("unified")]);
    compositions.resolveUnifiedOutput.mockImplementationOnce(async request => { version += 1; return { kind: "unified", ...request }; });
    await sync.sync("music");
    expect(delivered).toEqual([]);
    expect(syncDesktop).not.toHaveBeenCalled();
    await sync.sync("music");
    expect(delivered).toEqual(["unified"]);
    expect(syncDesktop).toHaveBeenCalledOnce();
  });

  it("still delivers to other sources and the desktop when one source fails to resolve, then reports the failure", async () => {
    const syncDesktop = vi.fn(async () => {});
    const { sync, delivered, compositions } = setup([registration("timers", { syncDesktop })], [client("broken"), client("healthy")]);
    compositions.resolveUnifiedOutput.mockImplementation(async request => {
      if (request.overlayId === "overlay-broken") throw new Error("overlay key revoked");
      return { kind: "unified", ...request };
    });
    await expect(sync.sync("timers")).rejects.toThrow("overlay key revoked");
    expect(delivered).toEqual(["healthy"]);
    expect(syncDesktop).toHaveBeenCalledOnce();
  });

  it("isolates modules: one module's failure neither stops nor delays another's sync", async () => {
    const musicDesktop = vi.fn(async () => {});
    const { sync } = setup([
      registration("timers", { syncDesktop: async () => { throw new Error("timers desktop failed"); } }),
      registration("music", { ordering: "coalesce", syncDesktop: musicDesktop })
    ], []);
    await expect(sync.syncAll()).rejects.toThrow("timers desktop failed");
    expect(musicDesktop).toHaveBeenCalledOnce();
    await expect(sync.sync("music")).resolves.toBeUndefined();
  });

  it("runs only the committed module's after-commit hook and ignores modules without one", async () => {
    const timers = vi.fn(async () => {});
    const music = vi.fn(async () => {});
    const { sync } = setup([registration("timers", { afterCommit: timers }), registration("music", { afterCommit: music })], []);
    const config = { moduleId: "timers", enabled: true } as OverlayModuleConfig;
    await sync.afterCommit(config);
    await sync.afterCommit({ ...config, moduleId: "alerts" });
    expect(timers).toHaveBeenCalledWith(config);
    expect(music).not.toHaveBeenCalled();
  });

  it("rejects syncs for unregistered modules and duplicate registrations", async () => {
    await expect(setup([], []).sync.sync("timers")).rejects.toThrow('Output sync for "timers" is not registered');
    expect(() => setup([registration("timers"), registration("timers")], [])).toThrow("registered twice");
  });

  it("drains queued serialized runs and the coalesced follow-up on close", async () => {
    const gate = deferred();
    const finished: string[] = [];
    const { sync } = setup([
      registration("timers", { syncDesktop: async () => { await gate.promise; finished.push("timers"); } }),
      registration("music", { ordering: "coalesce", syncDesktop: async () => { await gate.promise; finished.push("music"); } })
    ], []);
    void sync.sync("timers");
    void sync.sync("timers");
    void sync.sync("music");
    void sync.sync("music");
    let closed = false;
    const closing = sync.close().then(() => { closed = true; });
    await Promise.resolve();
    expect(closed).toBe(false);
    gate.resolve();
    await closing;
    expect(finished.sort()).toEqual(["music", "music", "timers", "timers"]);
  });
});
