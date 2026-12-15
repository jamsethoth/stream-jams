import { once } from "node:events";
import { serializeException } from "@stream-jams/core";
import { WebSocketServer, type WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeStreamerBotSocket, streamerBotMaxPayloadBytes } from "./node-streamerbot-socket.js";
import { StreamerBotClient, type StreamerBotClientDiagnostic } from "./streamerbot-client.js";

const servers: WebSocketServer[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

describe("createNodeStreamerBotSocket", () => {
  it("loads a compressed GetEvents catalog the size of Streamer.bot 1.0.7's", async () => {
    // Shape of the measured 1.0.7 catalog: 45 sources, 139 Twitch event types, 464 types in all.
    const catalog: Record<string, string[]> = { Twitch: Array.from({ length: 139 }, (_, index) => `TwitchEventTypeName${index}`) };
    for (let source = 0; source < 44; source += 1) {
      catalog[`Source${source}`] = Array.from({ length: source < 17 ? 8 : 7 }, (_, index) => `SourceEventTypeName${index}`);
    }
    expect(Object.values(catalog).flat()).toHaveLength(464);
    expect(JSON.stringify({ events: catalog }).length).toBeGreaterThan(10_000);
    const server = await startServer({ perMessageDeflate: { threshold: 0 } }, (socket, request) => {
      socket.send(JSON.stringify({ id: request.id, status: "ok", events: catalog }));
    });
    const client = createClient();

    try {
      client.connect({ host: "127.0.0.1", port: server.port, allowUnauthenticatedLocalConnection: true });
      await waitFor(() => client.getStatus().state === "connected");

      await expect(client.getEvents()).resolves.toEqual(catalog);
    } finally {
      client.disconnect();
    }
  });

  it.each([
    ["uncompressed", false],
    ["compressed", true]
  ] as const)("refuses an oversized %s frame and reconnects through the bounded backoff", async (_label, compressed) => {
    const padding = "secret-payload-".repeat(Math.ceil(streamerBotMaxPayloadBytes / 15));
    const server = await startServer({ perMessageDeflate: compressed ? { threshold: 0 } : false }, (socket, request) => {
      socket.send(JSON.stringify({ id: request.id, status: "ok", events: { Twitch: [padding] } }));
    });
    const diagnostics: StreamerBotClientDiagnostic[] = [];
    const scheduled: Array<{ readonly callback: () => void; readonly delayMs: number }> = [];
    const client = createClient({
      onDiagnostic: (entry) => { diagnostics.push(entry); },
      requestTimeoutMs: 5_000,
      schedule: (callback, delayMs) => { scheduled.push({ callback, delayMs }); }
    });

    try {
      client.connect({ host: "127.0.0.1", port: server.port, allowUnauthenticatedLocalConnection: true });
      await waitFor(() => client.getStatus().state === "connected");

      await expect(client.getEvents()).rejects.toThrow("Streamer.bot WebSocket error");
      await waitFor(() => client.getStatus().state === "reconnecting");
      expect(server.closeCodes).toEqual([1009]);
      expect(scheduled.map((item) => item.delayMs)).toEqual([5_000, 1_000]); // GetEvents timeout, then the first backoff step
      expect(diagnostics.map((entry) => entry.message)).toEqual(["Streamer.bot WebSocket error"]);
      const logged = JSON.stringify({ status: client.getStatus(), diagnostics: diagnostics.map((entry) => ({ ...entry, exception: serializeException(entry.exception) })) });
      expect(logged).toContain("Max payload size exceeded");
      expect(logged).not.toContain("secret-payload");

      scheduled[1]?.callback();
      await waitFor(() => client.getStatus().state === "connected");
    } finally {
      client.disconnect();
    }
  });
});

async function startServer(
  options: { readonly perMessageDeflate: false | { readonly threshold: number } },
  respond: (socket: WebSocket, request: { readonly id: string }) => void
): Promise<{ readonly port: number; readonly closeCodes: number[] }> {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0, ...options });
  servers.push(server);
  await once(server, "listening");
  const closeCodes: number[] = [];
  server.on("connection", (socket) => {
    socket.on("close", (code) => closeCodes.push(code));
    socket.send(JSON.stringify({ request: "Hello", info: { name: "Local Bot" } }));
    socket.on("message", (data) => respond(socket, JSON.parse(String(data)) as { readonly id: string }));
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Test WebSocket server did not expose a TCP port");
  }
  return { port: address.port, closeCodes };
}

function createClient(options: Partial<ConstructorParameters<typeof StreamerBotClient>[0]> = {}): StreamerBotClient {
  return new StreamerBotClient({ socketFactory: createNodeStreamerBotSocket, onEvent() {}, requestTimeoutMs: 1_000, ...options });
}

async function waitFor(condition: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for condition");
}
