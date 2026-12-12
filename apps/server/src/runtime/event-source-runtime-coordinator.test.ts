import { describe, expect, it } from "vitest";
import type { EventSource } from "../modules/events/event-source.js";
import { syncEventSourceRuntimes } from "./event-source-runtime-coordinator.js";

describe("syncEventSourceRuntimes", () => {
  it("syncs every source when no kind is given", async () => {
    const operations: string[] = [];
    await syncEventSourceRuntimes({ sources: [source("twitch", operations), source("streamerbot", operations)] });
    expect(operations.sort()).toEqual(["streamerbot:sync", "twitch:sync"]);
  });

  it.each([
    ["streamerbot", ["streamerbot:sync"]],
    ["twitch", ["twitch:sync"]]
  ] as const)("leaves the other source running when only %s changed", async (kind, expected) => {
    const operations: string[] = [];
    await syncEventSourceRuntimes({ sources: [source("twitch", operations), source("streamerbot", operations)], kinds: [kind] });
    expect(operations).toEqual(expected);
  });

  it("still syncs Streamer.bot when Twitch fails to connect, then reports the failure", async () => {
    const operations: string[] = [];
    const twitch: EventSource = {
      ...source("twitch", operations),
      syncActiveRegistration: async () => { throw new Error("token expired"); }
    };
    await expect(syncEventSourceRuntimes({ sources: [twitch, source("streamerbot", operations)] })).rejects.toThrow("token expired");
    expect(operations).toEqual(["streamerbot:sync"]);
  });
});

function source(kind: EventSource["kind"], operations: string[]): EventSource {
  return {
    kind,
    diagnosticsLabel: kind,
    syncActiveRegistration: async () => { operations.push(`${kind}:sync`); },
    disconnect: () => { operations.push(`${kind}:disconnect`); },
    getStatus: () => ({ state: "idle", lastErrorAt: null, message: null, referenceId: null }),
    getWarnings: () => ({ rejectedEventCount: 0, lastRejectedAt: null, lastRejectionReferenceId: null, missingEventTypes: [] })
  };
}
