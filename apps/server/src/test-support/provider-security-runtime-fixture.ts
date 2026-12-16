import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { WebSocket } from "ws";
import { createRuntimeFixture, startTestRuntime, type RuntimeFixtureOptions, type StartedTestRuntime } from "./runtime-fixture.js";

export function createProviderSocket(url: string) { return new WebSocket(url); }

/** The listening runtime fixture: the shared setup behind a real port and the built web app, for tests that use HTTP or a browser. */
export async function createProviderSecurityRuntimeFixture(options: Pick<RuntimeFixtureOptions, "desktopOverlayTransport" | "desktopVideoTransport" | "videoMetadataFetch"> = {}) {
  const reservation = createServer();
  await new Promise<void>(resolveListening => reservation.listen(0, "127.0.0.1", resolveListening));
  const address = reservation.address();
  if (address === null || typeof address === "string") throw new Error("Runtime fixture did not reserve TCP");
  await new Promise<void>(resolveClose => reservation.close(() => resolveClose()));
  const server = { host: "127.0.0.1" as const, port: address.port };
  const fixture = await createRuntimeFixture({ ...options, config: { server }, webBuildDirectory: resolve("apps/web/dist") });
  const { homeDirectory, secretStore } = fixture;
  let runtime: StartedTestRuntime | null = null;
  let headers: Record<string, string> = {};
  const start = async () => {
    // Portable restore includes source server preferences; keep this fixture's isolated listener.
    await fixture.configStore.updateConfig({ server });
    runtime = await startTestRuntime(fixture.options);
    const sessionResponse = await fetch(`${runtime.url}/auth/management/sessions`, { method: "POST" });
    if (sessionResponse.status !== 201) throw new Error(`Session bootstrap failed: ${sessionResponse.status}`);
    const session = await sessionResponse.json() as { id: string; csrfToken: string };
    headers = { authorization: `Bearer ${session.id}`, "x-stream-jams-csrf": session.csrfToken, origin: runtime.url };
    return runtime;
  };
  return {
    homeDirectory, secretStore,
    get runtime() { if (runtime === null) throw new Error("Runtime fixture is stopped"); return runtime; },
    get headers() { return headers; },
    start,
    async request(path: string, method = "GET", body?: unknown) {
      if (runtime === null) throw new Error("Runtime fixture is stopped");
      return fetch(`${runtime.url}${path}`, { method, headers: { ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    },
    async stop() { await runtime?.close(); runtime = null; },
    async readLogs() {
      const directory = join(homeDirectory, "data", "logs");
      const entries = await readdir(directory, { recursive: true, withFileTypes: true });
      return (await Promise.all(entries.filter(entry => entry.isFile()).map(entry => readFile(join(entry.parentPath, entry.name), "utf8")))).join("\n");
    },
    async close() { await runtime?.close(); runtime = null; await fixture.close(); }
  };
}
