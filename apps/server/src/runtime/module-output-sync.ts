import type { OverlayCompositionService, OverlayModuleConfig } from "@stream-jams/core";
import type { OverlayGatewayClient } from "../websocket/overlay-gateway.js";

type OutputClient = Pick<OverlayGatewayClient, "id" | "overlayId" | "moduleId" | "purpose" | "scope" | "targetProfileId">;
type Composition = Awaited<ReturnType<OverlayCompositionService["resolveModuleOutput"]>>;

/** Clients that show a module: unified sources and the module's own sources, live only unless test clients are asked for. */
export function selectModuleOutputClients<T extends OutputClient>(clients: readonly T[], moduleId: string, includeTest = false): T[] {
  return clients.filter(client => (includeTest || client.purpose === "live") && (client.scope === "unified" || client.moduleId === moduleId));
}

export interface ModuleOutputRegistration {
  readonly moduleId: string;
  /** serialize: every request runs, in order. coalesce: requests made during a run collapse into one follow-up run. */
  readonly ordering: "serialize" | "coalesce";
  /** Read before and after resolving; a changed value skips the now-stale browser and desktop delivery. */
  readonly version?: () => string | number;
  readonly syncDesktop?: () => Promise<void>;
  /** Runs after this module's config is committed. It owns its sync call and whether a failure reaches the caller. */
  readonly afterCommit: (config: OverlayModuleConfig) => Promise<void>;
}

export interface ModuleOutputSyncDependencies {
  readonly clients: () => readonly OutputClient[];
  readonly compositions: OverlayCompositionService;
  readonly unifiedModuleIds: () => readonly string[];
  /** Called before resolving; the returned function delivers, and drops the composition if a newer one was reserved since. */
  readonly reserveDelivery: (clientId: string) => (composition: Composition) => void;
  /** Records each run's failure for diagnostics and returns the run. */
  readonly track: (work: () => Promise<void>) => Promise<void>;
  readonly modules: readonly ModuleOutputRegistration[];
}

interface PendingRun { includeTest: boolean; readonly promise: Promise<void>; resolve(): void; reject(error: unknown): void }
interface Lane {
  readonly registration: ModuleOutputRegistration;
  tail: Promise<void>;
  active: Promise<void> | null;
  activeIncludesTest: boolean;
  pending: PendingRun | null;
}

/** Keeps each overlay module's browser sources and desktop overlay in step with its runtime state. */
export class ModuleOutputSync {
  readonly #deps: ModuleOutputSyncDependencies;
  readonly #lanes = new Map<string, Lane>();

  constructor(deps: ModuleOutputSyncDependencies) {
    this.#deps = deps;
    for (const registration of deps.modules) {
      if (this.#lanes.has(registration.moduleId)) throw new Error(`Output sync for "${registration.moduleId}" is registered twice`);
      this.#lanes.set(registration.moduleId, { registration, tail: Promise.resolve(), active: null, activeIncludesTest: false, pending: null });
    }
  }

  sync(moduleId: string, options: { readonly includeTest?: boolean } = {}): Promise<void> {
    const lane = this.#lanes.get(moduleId);
    if (lane === undefined) return Promise.reject(new Error(`Output sync for "${moduleId}" is not registered`));
    const includeTest = options.includeTest ?? false;
    return lane.registration.ordering === "serialize" ? this.#serialize(lane, includeTest) : this.#coalesce(lane, includeTest);
  }

  /** Starts every module's sync at once, so one module's failure does not hold back the others. */
  async syncAll(): Promise<void> {
    await Promise.all([...this.#lanes.keys()].map(moduleId => this.sync(moduleId)));
  }

  /** Modules without a registration have nothing to sync after a commit. */
  async afterCommit(config: OverlayModuleConfig): Promise<void> {
    await this.#lanes.get(config.moduleId)?.registration.afterCommit(config);
  }

  /** Waits for queued and running syncs; call after the change subscriptions are gone. */
  async close(): Promise<void> {
    for (const lane of this.#lanes.values()) {
      await lane.tail;
      while (lane.active !== null || lane.pending !== null) await Promise.allSettled([lane.active, lane.pending?.promise]);
    }
  }

  #serialize(lane: Lane, includeTest: boolean): Promise<void> {
    const pending = lane.tail.then(() => this.#deps.track(() => this.#run(lane.registration, includeTest)));
    lane.tail = pending.catch(
      // error-provenance: allow expected -- pending keeps the rejection for its caller and tracked diagnostics; the tail only keeps later syncs ordered
      () => undefined
    );
    return pending;
  }

  #coalesce(lane: Lane, includeTest: boolean): Promise<void> {
    if (lane.active === null) return this.#launch(lane, includeTest);
    if (lane.pending === null) {
      let resolve!: () => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<void>((accept, fail) => { resolve = accept; reject = fail; });
      void promise.catch(
        // error-provenance: allow expected -- tracked output work records failures; callers choose whether a sync failure is fatal
        () => {}
      );
      lane.pending = { includeTest: includeTest || lane.activeIncludesTest, promise, resolve, reject };
    } else {
      lane.pending.includeTest ||= includeTest;
    }
    return lane.pending.promise;
  }

  #launch(lane: Lane, includeTest: boolean): Promise<void> {
    lane.activeIncludesTest = includeTest;
    const work = this.#deps.track(() => this.#run(lane.registration, includeTest));
    lane.active = work;
    const finish = () => {
      lane.active = null;
      const next = lane.pending;
      lane.pending = null;
      if (next !== null) void this.#launch(lane, next.includeTest).then(next.resolve, next.reject);
    };
    void work.then(finish, finish);
    return work;
  }

  async #run(registration: ModuleOutputRegistration, includeTest: boolean): Promise<void> {
    const { moduleId } = registration;
    const version = registration.version?.();
    const current = () => registration.version?.() === version;
    const enabledModuleIds = this.#deps.unifiedModuleIds();
    const deliveries = await Promise.allSettled(selectModuleOutputClients(this.#deps.clients(), moduleId, includeTest).map(async client => {
      const deliver = this.#deps.reserveDelivery(client.id);
      const composition = client.scope === "module"
        ? await this.#deps.compositions.resolveModuleOutput({ moduleId, overlayId: client.overlayId, purpose: client.purpose,
          ...(client.targetProfileId == null ? {} : { targetProfileId: client.targetProfileId }) })
        : await this.#deps.compositions.resolveUnifiedOutput({ overlayId: client.overlayId, purpose: client.purpose, enabledModuleIds });
      if (current()) deliver(composition);
    }));
    const failures = deliveries.flatMap(result => result.status === "rejected" ? [result.reason] : []);
    // A browser source that failed to resolve does not hold back the desktop overlay.
    if (current()) await registration.syncDesktop?.().catch((error: unknown) => { failures.push(error); });
    if (failures.length === 1) throw failures[0] instanceof Error ? failures[0] : new Error(`${moduleId} output sync failed`, { cause: failures[0] });
    if (failures.length > 1) throw new AggregateError(failures, `${moduleId} output sync failed for ${failures.length} outputs`);
  }
}
