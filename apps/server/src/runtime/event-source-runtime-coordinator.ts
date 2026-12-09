import type { ProviderKind } from "@stream-jams/core";
import type { EventSource } from "../modules/events/event-source.js";

export interface EventSourceRuntimeCoordinatorOptions {
  readonly sources: readonly EventSource[];
  /** Kinds whose registration changed. Omit to sync every source; a running source of another kind is left alone. */
  readonly kinds?: readonly ProviderKind[] | undefined;
}

/**
 * Brings each event source in line with its own active registration. Sources are independent:
 * one starting, stopping or failing never starts or stops another.
 */
export async function syncEventSourceRuntimes(options: EventSourceRuntimeCoordinatorOptions): Promise<void> {
  const selected = options.sources.filter((source) => options.kinds === undefined || options.kinds.includes(source.kind));
  const results = await Promise.allSettled(selected.map((source) => source.syncActiveRegistration()));
  const failure = results.find((result) => result.status === "rejected");
  if (failure !== undefined) throw failure.reason;
}
