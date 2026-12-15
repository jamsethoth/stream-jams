import { describe, expect, it } from "vitest";
import type { EventSource } from "./event-source.js";

export interface EventSourceContractHarness {
  readonly source: EventSource;
  /** Makes a registration of this source's kind active or inactive. */
  setActive(active: boolean): void;
  /**
   * Starts delivering one event that intake will reject, and resolves once intake holds it. The resolved function
   * lets intake reject it and resolves once the source has handled the outcome.
   */
  startRejectedEvent(): Promise<() => Promise<void>>;
  /** Makes the source's provider authorization need an update before it can connect. */
  requireAuthorizationUpdate?(): void;
}

export interface EventSourceContractFeatures {
  /** The source has a provider authorization that can need an update. */
  readonly authorizationUpdate?: boolean;
}

/** Behaviour every event source adapter must share; each adapter's test file runs it with its own fake connection. */
export function describeEventSourceContract(
  name: string,
  create: () => Promise<EventSourceContractHarness> | EventSourceContractHarness,
  features: EventSourceContractFeatures = {}
): void {
  describe(`${name} as an event source`, () => {
    it("connects when a registration of its kind is active", async () => {
      const { source, setActive } = await create();
      setActive(true);
      await source.syncActiveRegistration();
      expect(source.getStatus()).toMatchObject({ state: "connected", message: null, referenceId: null });
      expect(source.getStatus().reason).toBeUndefined();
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
      expect(source.getStatus().reason).toBeUndefined();
    });

    it("reports a rejected event as a warning, never in its live status, and starts counting again on disconnect and connect", async () => {
      const { source, setActive, startRejectedEvent } = await create();
      setActive(true);
      await source.syncActiveRegistration();

      await (await startRejectedEvent())();
      expect(source.getStatus()).toMatchObject({ state: "connected", message: null, referenceId: null });
      expect(source.getWarnings()).toMatchObject({ rejectedEventCount: 1, lastRejectedAt: expect.any(String) });
      expect(source.getWarnings().lastRejectionReferenceId).not.toBeNull();

      source.disconnect();
      expect(source.getWarnings()).toMatchObject({ rejectedEventCount: 0, lastRejectedAt: null, lastRejectionReferenceId: null });

      await (await startRejectedEvent())();
      expect(source.getWarnings().rejectedEventCount).toBe(1);
      await source.syncActiveRegistration();
      expect(source.getWarnings()).toMatchObject({ rejectedEventCount: 0, lastRejectedAt: null, lastRejectionReferenceId: null });
    });

    it("ignores the rejection of an event that arrived before Stream Jams disconnected and connected it again", async () => {
      const { source, setActive, startRejectedEvent } = await create();
      setActive(true);
      await source.syncActiveRegistration();

      const finishStale = await startRejectedEvent();
      source.disconnect();
      await source.syncActiveRegistration();
      await finishStale();
      expect(source.getWarnings().rejectedEventCount).toBe(0);

      await (await startRejectedEvent())();
      expect(source.getWarnings().rejectedEventCount).toBe(1);
    });

    it.runIf(features.authorizationUpdate === true)(
      "names an authorization update as the reason for its error, and drops the reason on disconnect",
      async () => {
        const { source, setActive, requireAuthorizationUpdate } = await create();
        expect(requireAuthorizationUpdate).toBeTypeOf("function");
        setActive(true);
        requireAuthorizationUpdate?.();
        await source.syncActiveRegistration();
        expect(source.getStatus()).toMatchObject({ state: "error", reason: "authorization-update-required" });
        expect(source.getStatus().referenceId).not.toBeNull();

        source.disconnect();
        expect(source.getStatus()).toMatchObject({ state: "idle", message: null, referenceId: null });
        expect(source.getStatus().reason).toBeUndefined();
      }
    );
  });
}
