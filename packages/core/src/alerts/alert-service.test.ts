import type { AlertRepository } from "./repository.js";
import type { AlertCollection, AlertRule } from "./types.js";
import { describe, expect, it } from "vitest";
import { AlertCollectionNotFoundError, DefaultAlertService, LastActiveAlertCollectionError } from "./alert-service.js";

describe("DefaultAlertService", () => {
  it("lists collections and rules and renames a collection through the repository", async () => {
    const repository = new InMemoryAlertRepository();
    const service = new DefaultAlertService({ repository });
    const collection = await repository.saveCollection({ id: "collection_main", name: "Main Alerts", enabled: true });
    const rule = await repository.saveRule(createRule("rule_follow", [collection.id]));

    await expect(service.listCollections()).resolves.toEqual([collection]);
    await expect(service.listRules()).resolves.toEqual([rule]);
    await expect(service.updateCollection(collection.id, { name: "Main Show Alerts", enabled: true })).resolves.toEqual({
      id: collection.id,
      name: "Main Show Alerts",
      enabled: true
    });
    await expect(repository.findCollectionById(collection.id)).resolves.toMatchObject({ name: "Main Show Alerts" });
  });

  it("rejects disabling the sole active alert collection and leaves it unchanged", async () => {
    const repository = new InMemoryAlertRepository();
    const service = new DefaultAlertService({ repository });
    const collection = await repository.saveCollection({ id: "collection_main", name: "Main", enabled: true });

    await expect(service.updateCollection(collection.id, { name: "Renamed", enabled: false })).rejects.toEqual(
      new LastActiveAlertCollectionError(collection.id)
    );
    await expect(repository.findCollectionById(collection.id)).resolves.toEqual(collection);
  });

  it("returns a typed not-found error when renaming a missing collection", async () => {
    const service = new DefaultAlertService({ repository: new InMemoryAlertRepository() });

    await expect(service.updateCollection("missing_collection", { name: "Missing", enabled: true })).rejects.toEqual(
      new AlertCollectionNotFoundError("missing_collection")
    );
  });

  it("reports the active collection and applies individual rule disable precedence", async () => {
    const repository = new InMemoryAlertRepository();
    const service = new DefaultAlertService({ repository });
    await repository.saveCollection({ id: "collection_main", name: "Main", enabled: true });
    await repository.saveCollection({ id: "collection_disabled", name: "Disabled", enabled: false });
    // The repository keeps one active collection, so activating Bonus deactivates Main.
    await repository.saveCollection({ id: "collection_bonus", name: "Bonus", enabled: true });
    const sharedRule = await repository.saveRule(createRule("rule_shared", ["collection_main", "collection_bonus"]));
    await repository.saveRule({ ...createRule("rule_disabled", ["collection_bonus"]), enabled: false });
    await repository.saveRule(createRule("rule_inactive_collection", ["collection_disabled"]));
    await repository.saveRule({ ...createRule("rule_raid", ["collection_bonus"]), eventType: "raid" });

    await expect(service.getActivationState()).resolves.toEqual({
      enabledCollectionIds: ["collection_bonus"],
      disabledRuleIds: ["rule_disabled"]
    });
    await expect(service.listActiveRules({ eventType: "follow" })).resolves.toEqual([sharedRule]);
    await expect(service.listActiveRules()).resolves.toHaveLength(2);
  });
});

function createRule(id: string, collectionIds: readonly string[]): AlertRule {
  return {
    id,
    name: "Follow Alert",
    eventType: "follow",
    enabled: true,
    collectionIds,
    conditions: [],
    variants: [
      {
        id: `${id}_variant`,
        name: "Default",
        enabled: true,
        weight: 1,
        visualAssetId: null,
        audioAssetId: null,
        textTemplate: "Thanks {actor.displayName}!",
        ttsConfig: null,
        durationMs: 5000,
        layout: { x: 100, y: 200, width: 640, height: 360, zIndex: 1 }
      }
    ],
    cooldownSeconds: 30,
    priority: 10
  };
}

class InMemoryAlertRepository implements AlertRepository {
  readonly #collections = new Map<string, AlertCollection>();
  readonly #rules = new Map<string, AlertRule>();
  async saveCollection(collection: AlertCollection): Promise<AlertCollection> {
    if (collection.enabled) {
      for (const [id, existing] of this.#collections) {
        if (id !== collection.id && existing.enabled) this.#collections.set(id, { ...existing, enabled: false });
      }
    }
    this.#collections.set(collection.id, collection);
    return collection;
  }

  async findCollectionById(collectionId: string): Promise<AlertCollection | null> {
    return this.#collections.get(collectionId) ?? null;
  }

  async listCollections(): Promise<readonly AlertCollection[]> {
    return Array.from(this.#collections.values()).sort((left, right) => left.id.localeCompare(right.id));
  }

  async deleteCollection(collectionId: string): Promise<void> {
    this.#collections.delete(collectionId);
  }

  async saveRule(rule: AlertRule): Promise<AlertRule> {
    this.#rules.set(rule.id, rule);
    return rule;
  }

  async findRuleById(ruleId: string): Promise<AlertRule | null> {
    return this.#rules.get(ruleId) ?? null;
  }

  async listRules(): Promise<readonly AlertRule[]> {
    return Array.from(this.#rules.values()).sort((left, right) => left.id.localeCompare(right.id));
  }

  async listActiveRules(input: { readonly eventType?: AlertRule["eventType"] } = {}): Promise<readonly AlertRule[]> {
    const enabledCollectionIds = new Set(
      Array.from(this.#collections.values()).filter((collection) => collection.enabled).map((collection) => collection.id)
    );
    return (await this.listRules()).filter((rule) =>
      rule.enabled &&
      (input.eventType === undefined || rule.eventType === input.eventType) &&
      rule.collectionIds.some((collectionId) => enabledCollectionIds.has(collectionId))
    );
  }

  async deleteRule(ruleId: string): Promise<void> {
    this.#rules.delete(ruleId);
  }
}
