import type { AlertRepository } from "./repository.js";
import type { AlertActivationState, AlertCollection, AlertRule, AlertVariant } from "./types.js";
import type { AlertEventType } from "../events/types.js";

export type CreateAlertVariantInput = Omit<AlertVariant, "id">;
export interface CreateAlertRuleInput extends Omit<AlertRule, "id" | "variants"> {
  readonly variants: readonly CreateAlertVariantInput[];
}

export type AlertConfigurationIdKind = "collection" | "rule" | "variant";

export interface ListActiveAlertRulesInput {
  readonly eventType?: AlertEventType;
}

/**
 * Read side of Alert configuration. Every Alert write goes through the Alert Set aggregate
 * mutation store, so a rule never exists without its editor document.
 */
export interface AlertService {
  listCollections(): Promise<readonly AlertCollection[]>;
  listRules(): Promise<readonly AlertRule[]>;
  getActivationState(): Promise<AlertActivationState>;
  listActiveRules(input?: ListActiveAlertRulesInput): Promise<readonly AlertRule[]>;
}

export interface AlertServiceDependencies {
  readonly repository: AlertRepository;
}

export class DefaultAlertService implements AlertService {
  readonly #repository: AlertRepository;

  constructor(dependencies: AlertServiceDependencies) {
    this.#repository = dependencies.repository;
  }

  async listCollections(): Promise<readonly AlertCollection[]> {
    return this.#repository.listCollections();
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
}
