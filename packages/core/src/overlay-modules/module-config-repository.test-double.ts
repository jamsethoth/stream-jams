import type { OverlayModuleConfigRepository } from "./module-config-service.js";
import type { OverlayModuleConfig } from "./types.js";

/** For core's own tests: core cannot import `@stream-jams/test-support`, which depends on core. */
export class InMemoryOverlayModuleConfigRepository implements OverlayModuleConfigRepository {
  readonly #configsByModuleId = new Map<string, OverlayModuleConfig>();

  constructor(configs: readonly OverlayModuleConfig[] = []) {
    for (const config of configs) {
      this.#configsByModuleId.set(config.moduleId, config);
    }
  }

  async getModuleConfig(moduleId: string): Promise<OverlayModuleConfig | null> {
    return this.#configsByModuleId.get(moduleId) ?? null;
  }

  async saveModuleConfig(config: OverlayModuleConfig): Promise<void> {
    this.#configsByModuleId.set(config.moduleId, config);
  }
}
