import { expect, it, vi } from "vitest";
import { canonicalBusEvent } from "../../test-support/bus-event-fixtures.js";
import type { EffectAdmissionResult } from "./effect-admission-service.js";
import { createScreenEffectsBusConsumer } from "./screen-effects-bus-consumer.js";

const event = canonicalBusEvent({
  id: "follow-1", type: "follow", providerId: "twitch", sourcePlatform: "twitch", ingestProvider: "twitch", occurredAt: "2026-12-15T12:00:00.000Z",
  actor: { id: "viewer-1", displayName: "Viewer" }, message: null, metadata: {}, amount: null
});
const context = { checkpoint: () => {} };

function setup(admission: () => Promise<EffectAdmissionResult>) {
  const admit = vi.fn(admission);
  const startNext = vi.fn(async () => {});
  const onError = vi.fn();
  return { admit, startNext, onError, consumer: createScreenEffectsBusConsumer({ admit, playback: { startNext }, onError }) };
}

it("registers as a single-attempt consumer under its persisted name", () => {
  expect(setup(vi.fn()).consumer).toMatchObject({ id: "screen-effects", maxAttempts: 1 });
});

it.each([
  ["admitted", [{ effectId: "full", status: "full" }, { effectId: "queued", status: "queued" }]],
  ["no-match", [{ effectId: "full", status: "full" }]],
  ["no-match", []]
] as const)("reports %s and nudges playback after admission", async (outcome, outcomes) => {
  const { admit, startNext, onError, consumer } = setup(async () => ({ status: "processed", eventId: event.eventId, outcomes }) as EffectAdmissionResult);
  await expect(consumer.handle(event, context)).resolves.toBe(outcome);
  expect(admit).toHaveBeenCalledExactlyOnceWith(event);
  expect(startNext).toHaveBeenCalledOnce();
  expect(admit.mock.invocationCallOrder[0]).toBeLessThan(startNext.mock.invocationCallOrder[0]!);
  expect(onError).not.toHaveBeenCalled();
});

it("reports its own failure without nudging playback, and tells the bus only that the delivery failed", async () => {
  const failure = new Error("Effect queue unavailable");
  const { startNext, onError, consumer } = setup(() => Promise.reject(failure));
  await expect(consumer.handle(event, context)).resolves.toBe("failed");
  expect(startNext).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledExactlyOnceWith(failure, event);
});

it("reports a playback start failure as a failed delivery", async () => {
  const { startNext, onError, consumer } = setup(async () => ({ status: "no-matches", eventId: event.eventId, outcomes: [] }));
  const failure = new Error("Effect playback unavailable");
  startNext.mockRejectedValueOnce(failure);
  await expect(consumer.handle(event, context)).resolves.toBe("failed");
  expect(onError).toHaveBeenCalledExactlyOnceWith(failure, event);
});

it("wraps a thrown non-error and keeps a failing report out of the bus", async () => {
  const { onError, consumer } = setup(() => Promise.reject("not an Error"));
  onError.mockImplementationOnce(() => { throw new Error("Effects reporter unavailable"); });
  await expect(consumer.handle(event, context)).resolves.toBe("failed");
  expect(onError).toHaveBeenCalledExactlyOnceWith(new Error("Screen Effects trigger handling failed", { cause: "not an Error" }), event);
});
