import type {
  CreateOverlayKeyInput,
  OverlayAccessKey,
  OverlayAccessKeyCreateRecordInput,
  OverlayAccessKeyRepository
} from "@stream-jams/core";

export class InMemoryOverlayAccessKeyRepository implements OverlayAccessKeyRepository {
  readonly #records = new Map<string, OverlayAccessKey>();

  get records(): readonly OverlayAccessKey[] {
    return Array.from(this.#records.values());
  }

  async create(input: OverlayAccessKeyCreateRecordInput): Promise<OverlayAccessKey> {
    const record: OverlayAccessKey = {
      ...input,
      targetProfileId: input.targetProfileId ?? null,
      revokedAt: null
    };
    this.#records.set(record.id, record);
    return record;
  }

  async findById(keyId: string): Promise<OverlayAccessKey | null> {
    return this.#records.get(keyId) ?? null;
  }

  async findByHash(keyHash: string): Promise<OverlayAccessKey | null> {
    return this.records.find((record) => record.keyHash === keyHash) ?? null;
  }

  async hasOutput(input: CreateOverlayKeyInput): Promise<boolean> {
    return (await this.findByOutput(input)).length > 0;
  }

  async findByOutput(input: CreateOverlayKeyInput): Promise<readonly OverlayAccessKey[]> {
    return this.records.filter(
      (record) =>
        record.overlayId === input.overlayId &&
        record.scope === input.scope &&
        record.moduleId === input.moduleId &&
        (record.targetProfileId ?? null) === (input.targetProfileId ?? null) &&
        record.purpose === input.purpose
    );
  }

  async update(record: OverlayAccessKey): Promise<OverlayAccessKey | null> {
    if (!this.#records.has(record.id)) {
      return null;
    }

    this.#records.set(record.id, record);
    return record;
  }
}
