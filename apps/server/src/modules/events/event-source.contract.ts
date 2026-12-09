import { describe, expect, it } from "vitest";
import type { EventSource } from "./event-source.js";

export interface EventSourceContractHarness {
  readonly source: EventSource;
  /** Makes a registration of this source's kind active or inactive. */
  setActive(active: boolean): void;
}

/** Behaviour every event source adapter must share; each adapter's test file runs it with its own fake connection. */
export function describeEventSourceContract(name: string, create: () => Promise<EventSourceContractHarness> | EventSourceContractHarness): void {
  describe(`${name} as an event source`, () => {
    it("connects when a registration of its kind is active", async () => {
      const { source, setActive } = await create();
      setActive(true);
      await source.syncActiveRegistration();
      expect(source.getStatus()).toMatchObject({ state: "connected", message: null, referenceId: null });
    });

    it("stays idle when no registration of its kind is active", async () => {
      const { source, setActive } = await create();
      setActive(false);
      await source.syncActiveRegistration();
      expect(source.getStatus().state).toBe("idle");
    });

    it("disconnects when its registration stops being active", async () => {
      const { source, setActive } = await create();
      setActive(true);
      await source.syncActiveRegistration();
      setActive(false);
      await source.syncActiveRegistration();
      expect(source.getStatus().state).toBe("idle");
    });

    it("is idle with no problem after disconnect", async () => {
      const { source, setActive } = await create();
      setActive(true);
      await source.syncActiveRegistration();
      source.disconnect();
      expect(source.getStatus()).toMatchObject({ state: "idle", message: null, referenceId: null });
    });
  });
}
