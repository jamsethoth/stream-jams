import { expect, it, vi } from "vitest";
import { canonicalBusEvent } from "../../test-support/bus-event-fixtures.js";
import { createTimersBusConsumer } from "./timers-bus-consumer.js";

const event = canonicalBusEvent({
  id: "follow-1", type: "follow", providerId: "twitch", sourcePlatform: "twitch", ingestProvider: "twitch", occurredAt: "2026-12-15T12:00:00.000Z",
  actor: { id: "viewer-1", displayName: "Viewer" }, message: null, metadata: {}, amount: null
});
const context = { checkpoint: () => {} };

it("registers as a single-attempt consumer under its persisted name", () => {
  expect(createTimersBusConsumer({ events: { handleEvent: vi.fn() }, onError: vi.fn() })).toMatchObject({ id: "timers", maxAttempts: 1 });
});

it.each([[true, "admitted"], [false, "no-match"]] as const)("reports a rule match of %s as %s", async (matched, outcome) => {
  const handleEvent = vi.fn(async () => matched);
  const onError = vi.fn();
  await expect(createTimersBusConsumer({ events: { handleEvent }, onError }).handle(event, context)).resolves.toBe(outcome);
  expect(handleEvent).toHaveBeenCalledExactlyOnceWith(event);
  expect(onError).not.toHaveBeenCalled();
});

it("reports its own failure and tells the bus only that the delivery failed", async () => {
  const failure = new Error("Timer storage unavailable");
  const onError = vi.fn();
  await expect(createTimersBusConsumer({ events: { handleEvent: () => Promise.reject(failure) }, onError }).handle(event, context)).resolves.toBe("failed");
  expect(onError).toHaveBeenCalledExactlyOnceWith(failure, event);
});

it("lets the bus record the failure when its own report fails", async () => {
  const consumer = createTimersBusConsumer({
    events: { handleEvent: () => Promise.reject(new Error("Timer storage unavailable")) },
    onError: () => { throw new Error("Timers reporter unavailable"); }
  });
  await expect(consumer.handle(event, context)).rejects.toThrow("Timers reporter unavailable");
});
