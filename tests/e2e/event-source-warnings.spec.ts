import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { InMemorySecretStore } from "../../packages/test-support/dist/index.js";
import { createDefaultAppConfig } from "../../apps/server/dist/config/default-config.js";
import { FileConfigStore } from "../../apps/server/dist/config/file-config-store.js";
import { startLocalRuntime, type StartedLocalRuntime } from "../../apps/server/dist/runtime/start-local-runtime.js";

/** Stands in for an older Streamer.bot: answers the protocol requests but offers only the core Twitch events. */
class FakeStreamerBotSocket {
  readonly #messageListeners: ((event: { readonly data: unknown }) => void | Promise<void>)[] = [];
  readonly #closeListeners: ((event: { readonly code?: number; readonly reason?: string }) => void | Promise<void>)[] = [];

  addEventListener(event: string, listener: never): void {
    if (event === "message") {
      this.#messageListeners.push(listener);
      if (this.#messageListeners.length === 1) queueMicrotask(() => void this.emit({ request: "Hello", info: { version: "1.0.0" } }));
    }
    if (event === "close") this.#closeListeners.push(listener);
  }

  send(data: string): void {
    const request = JSON.parse(data) as { readonly id: string; readonly request: string };
    const response = request.request === "GetEvents"
      ? { id: request.id, request: request.request, status: "ok", events: { Twitch: ["Follow", "Sub", "ReSub", "Cheer", "Raid", "RewardRedemption", "GiftSub"] } }
      : { id: request.id, request: request.request, status: "ok" };
    queueMicrotask(() => void this.emit(response));
  }

  close(): void {
    for (const listener of this.#closeListeners) void listener({ code: 1000, reason: "closed" });
  }

  async emit(data: unknown): Promise<void> {
    for (const listener of this.#messageListeners) await listener({ data });
  }
}

test("a rejected Streamer.bot event shows as a warning beside a Healthy live status", async ({ page, request }) => {
  test.setTimeout(90_000);
  const root = await mkdtemp(join(tmpdir(), "stream-jams-event-source-warnings-"));
  const listener = createServer();
  await new Promise<void>(done => listener.listen(0, "127.0.0.1", done));
  const address = listener.address();
  if (address === null || typeof address === "string") throw new Error("Expected isolated port");
  await new Promise<void>((done, reject) => listener.close(error => error ? reject(error) : done()));
  const config = { ...createDefaultAppConfig(root), server: { host: "127.0.0.1" as const, port: address.port } };
  const sockets: FakeStreamerBotSocket[] = [];
  let runtime: StartedLocalRuntime | undefined;
  try {
    runtime = await startLocalRuntime({
      homeDirectory: root,
      webBuildDirectory: resolve("apps/web/dist"),
      configStore: new FileConfigStore({ configFilePath: join(root, "config.json"), defaultConfig: config }),
      environment: {},
      secretStore: new InMemorySecretStore(),
      streamerBotSocketFactory: () => {
        const socket = new FakeStreamerBotSocket();
        sockets.push(socket);
        return socket as never;
      }
    });
    const url = runtime.url;
    const session = await (await request.post(`${url}/auth/management/sessions`)).json() as { id: string; csrfToken: string };
    const headers = { authorization: `Bearer ${session.id}`, "x-stream-jams-csrf": session.csrfToken };
    const registration = await request.post(`${url}/management/providers`, {
      headers,
      data: {
        name: "Studio Streamer.bot",
        kind: "streamerbot",
        configuration: { protocol: "ws", host: "127.0.0.1", port: 8080, endpoint: "/", allowUnauthenticatedLocalConnection: true }
      }
    });
    expect(registration.ok(), await registration.text()).toBe(true);
    const providerId = (await registration.json() as { provider: { provider: { id: string; active: boolean } } }).provider.provider.id;
    const activation = await request.post(`${url}/management/providers/${providerId}/activate`, { headers, data: { confirmWarnings: true } });
    expect(activation.ok(), await activation.text()).toBe(true);
    await expect.poll(() => runtime!.composition.streamerBotEventSource.getStatus().state).toBe("connected");

    // A Raid without its required fields fails normalization.
    await sockets.at(-1)!.emit({ timeStamp: new Date().toISOString(), event: { source: "Twitch", type: "Raid" }, data: { viewers: 42 } });
    const reference = runtime.composition.streamerBotEventSource.getWarnings().lastRejectionReferenceId;
    expect(reference).not.toBeNull();

    await page.goto(`${url}/manage/event-sources`);
    const row = page.getByRole("row", { name: /Studio Streamer\.bot/u });
    await expect(row.getByText("Healthy", { exact: true })).toBeVisible();
    await expect(row.getByText("Warning", { exact: true })).toBeVisible();
    await expect(row.getByText("Error", { exact: true })).toHaveCount(0);

    await row.click();
    await expect(page.getByText("1 event rejected since this source connected")).toBeVisible();
    await expect(page.getByText(/^Studio Streamer\.bot does not offer \d+ events Stream Jams uses$/u)).toBeVisible();
    await expect(page.getByText(/Missing: GiftBomb,/u)).toBeVisible();
    await expect(page.getByRole("link", { name: "Open diagnostics" })).toHaveAttribute("href", `/manage/diagnostics?reference=${encodeURIComponent(reference!)}`);
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    await runtime?.close();
    await rm(root, { recursive: true, force: true });
  }
});
