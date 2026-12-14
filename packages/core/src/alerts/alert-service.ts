import type { AlertRepository } from "./repository.js";
import type { AlertActivationState, AlertCollection, AlertRule, AlertVariant } from "./types.js";
import type { AlertEventType } from "../events/types.js";
import { alertCollectionSchema } from "./schemas.js";

export const updateAlertCollectionInputSchema = alertCollectionSchema.omit({
  id: true
});

export type UpdateAlertCollectionInput = Omit<AlertCollection, "id">;
export type CreateAlertVariantInput = Omit<AlertVariant, "id">;
export interface CreateAlertRuleInput extends Omit<AlertRule, "id" | "variants"> {
  readonly variants: readonly CreateAlertVariantInput[];
}

export type AlertConfigurationIdKind = "collection" | "rule" | "variant";

export interface ListActiveAlertRulesInput {
  readonly eventType?: AlertEventType;
}

/**
 * Read side of Alert configuration plus Alert Set rename. Every other Alert write goes through the
 * Alert Set aggregate mutation store, so a rule never exists without its editor document.
 */
export interface AlertService {
  listCollections(): Promise<readonly AlertCollection[]>;
  updateCollection(collectionId: string, input: UpdateAlertCollectionInput): Promise<AlertCollection>;
  listRules(): Promise<readonly AlertRule[]>;
  getActivationState(): Promise<AlertActivationState>;
  listActiveRules(input?: ListActiveAlertRulesInput): Promise<readonly AlertRule[]>;
}

export interface AlertServiceDependencies {
  readonly repository: AlertRepository;
}

export class AlertCollectionNotFoundError extends Error {
  constructor(readonly collectionId: string) {
    super(`Alert collection "${collectionId}" was not found`);
    this.name = "AlertCollectionNotFoundError";
  }
}

export class LastActiveAlertCollectionError extends Error {
  constructor(readonly collectionId: string) {
    super("At least one alert collection must remain active");
    this.name = "LastActiveAlertCollectionError";
  }
}

export class DefaultAlertService implements AlertService {
  readonly #repository: AlertRepository;

  constructor(dependencies: AlertServiceDependencies) {
    this.#repository = dependencies.repository;
  }

  async listCollections(): Promise<readonly AlertCollection[]> {
    return this.#repository.listCollections();
  }

  async updateCollection(collectionId: string, input: UpdateAlertCollectionInput): Promise<AlertCollection> {
    const current = await this.#repository.findCollectionById(collectionId);
    if (current === null) {
      throw new AlertCollectionNotFoundError(collectionId);
    }
    const parsed = updateAlertCollectionInputSchema.parse(input);
    if (current.enabled && !parsed.enabled) await this.#requireAnotherActiveCollection(collectionId);
    return this.#repository.saveCollection(
      alertCollectionSchema.parse({
        id: collectionId,
        ...parsed
      })
    );
  }

  async listRules(): Promise<readonly AlertRule[]> {
    return this.#repository.listRules();
  }

  async getActivationState(): Promise<AlertActivationState> {
    const [collections, rules] = await Promise.all([this.#repository.listCollections(), this.#repository.listRules()]);
    return {
      enabledCollectionIds: collections.filter((collection) => collection.enabled).map((collection) => collection.id),
      disabledRuleIds: rules.filter((rule) => !rule.enabled).map((rule) => rule.id)
    };
  }

  async listActiveRules(input: ListActiveAlertRulesInput = {}): Promise<readonly AlertRule[]> {
    return this.#repository.listActiveRules(input);
  }

  async #requireAnotherActiveCollection(collectionId: string): Promise<void> {
    const collections = await this.#repository.listCollections();
    if (!collections.some((collection) => collection.id !== collectionId && collection.enabled)) {
      throw new LastActiveAlertCollectionError(collectionId);
    }
  }
}
