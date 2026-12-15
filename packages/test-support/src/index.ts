import type { OverlayModuleConfig, OverlayModuleConfigRepository, SecretRef, SecretStore } from "@stream-jams/core";
export { startPearProtocolFixture, type PearProtocolFixture } from "./pear-protocol-fixture.js";
export { assertMusicSourceContract, type MusicSourceContractScenario } from "./music-source-contract.js";
export { createDisposableMusicSourceFixture } from "./music-source-fixture.js";

export type SecretRefKey = (ref: SecretRef) => string;

export function createSequence(prefix: string): () => string {
  let value = 0;
  return () => {
    value += 1;
    return `${prefix}-${value}`;
  };
}

export function createSecretRefKey(ref: SecretRef): string {
  return `${ref.namespace}:${ref.accountId}:${ref.name}`;
}

export class InMemorySecretStore implements SecretStore {
  readonly values = new Map<string, string>();
  readonly #keyForRef: SecretRefKey;

  constructor(keyForRef: SecretRefKey = createSecretRefKey) {
    this.#keyForRef = keyForRef;
  }

  async setSecret(ref: SecretRef, value: string): Promise<void> {
    this.values.set(this.#keyForRef(ref), value);
  }

  async getSecret(ref: SecretRef): Promise<string | null> {
    return this.values.get(this.#keyForRef(ref)) ?? null;
  }

  async deleteSecret(ref: SecretRef): Promise<void> {
    this.values.delete(this.#keyForRef(ref));
  }
}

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

export function expectNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`);
}
