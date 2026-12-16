import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppConfig } from "@stream-jams/core";
import { InMemorySecretStore } from "@stream-jams/test-support";
import { createDefaultAppConfig } from "../config/default-config.js";
import { FileConfigStore } from "../config/file-config-store.js";
import { testPort } from "../config/runtime-profile.js";
import {
  createRuntimeAppComposition,
  type RuntimeAppComposition,
  type RuntimeAppCompositionOptions,
  type RuntimeCompositionInternals
} from "../runtime/runtime-composition.js";
import { startLocalRuntime, type StartedLocalRuntime } from "../runtime/start-local-runtime.js";
import { forbiddenTwitchSocket, offlineVideoMetadataFetch, ThrowingTwitchApiClient, ThrowingTwitchEventSubApiClient } from "./runtime-fakes.js";

/** What a test changes about the runtime; the fixture supplies everything else. */
export interface RuntimeFixtureOptions extends Partial<Omit<RuntimeAppCompositionOptions, "homeDirectory" | "configStore">> {
  readonly config?: Partial<AppConfig>;
}

/**
 * The test handle for a composed runtime's internals. Only tests may call it: production code sees
 * RuntimeAppComposition, which carries just the members production reads.
 */
export function runtimeInternals(composition: RuntimeAppComposition): RuntimeCompositionInternals {
  return composition as RuntimeCompositionInternals;
}

export interface StartedTestRuntime extends StartedLocalRuntime {
  readonly composition: RuntimeCompositionInternals;
}

/** startLocalRuntime with the internals in reach. It adds no defaults: the caller owns the home and the options. */
export async function startTestRuntime(options: RuntimeAppCompositionOptions): Promise<StartedTestRuntime> {
  const runtime = await startLocalRuntime(options);
  return { ...runtime, composition: runtimeInternals(runtime.composition) };
}

/**
 * One disposable runtime setup: a temporary home in the test profile, a stub web build, in-memory
 * secrets and Twitch doubles that refuse any call. Vitest tests use useRuntimeFixture, which also
 * cleans up; Playwright specs use the listening fixture in provider-security-runtime-fixture.ts.
 */
export async function createRuntimeFixture({ config, environment, ...overrides }: RuntimeFixtureOptions = {}) {
  const homeDirectory = await mkdtemp(join(tmpdir(), "stream-jams-runtime-"));
  const secretStore = new InMemorySecretStore();
  const configStore = new FileConfigStore({ configFilePath: join(homeDirectory, "config.json"), defaultConfig: {
    ...createDefaultAppConfig(homeDirectory),
    server: { host: "127.0.0.1", port: testPort },
    storage: { dataDirectory: join(homeDirectory, "data"), assetDirectory: join(homeDirectory, "assets") },
    ...config
  } });
  const options: RuntimeAppCompositionOptions = {
    homeDirectory,
    webBuildDirectory: overrides.webBuildDirectory ?? await writeStubWebBuild(homeDirectory),
    configStore,
    // A test that passes a credential adapter is checking the credential path, so it gets no secret store.
    ...(overrides.credentialAdapter === undefined ? { secretStore } : {}),
    twitchApiClient: new ThrowingTwitchApiClient(),
    twitchEventSubApiClient: new ThrowingTwitchEventSubApiClient(),
    twitchEventSubSocketFactory: forbiddenTwitchSocket,
    videoMetadataFetch: offlineVideoMetadataFetch,
    scheduleRecurring: () => ({}),
    cancelRecurring: () => {},
    ...overrides,
    environment: {
      STREAM_JAMS_PROFILE: "test",
      STREAM_JAMS_HOME: homeDirectory,
      // Set for the whole run by the Vitest and Playwright global setup; the runtime refuses to start without it.
      STREAM_JAMS_KEYRING_PREFIX: process.env.STREAM_JAMS_KEYRING_PREFIX,
      ...environment
    }
  };
  const compositions: RuntimeAppComposition[] = [];
  return {
    homeDirectory, configStore, secretStore, options,
    /** Composes a runtime on this home without listening. Call it again after close() to test a restart. */
    async compose(restartOptions: Partial<Omit<RuntimeAppCompositionOptions, "environment" | "homeDirectory">> = {}): Promise<RuntimeCompositionInternals> {
      const composition = await createRuntimeAppComposition({ ...options, ...restartOptions });
      compositions.push(composition);
      return runtimeInternals(composition);
    },
    async close(): Promise<void> {
      try { await Promise.all(compositions.splice(0).map(composition => composition.close())); }
      finally { await rm(homeDirectory, { recursive: true, force: true }); }
    }
  };
}

/** Opens a management session and returns the headers its requests need. */
export async function managementHeaders(app: RuntimeAppComposition["app"]) {
  const response = await app.inject({ method: "POST", url: "/auth/management/sessions" });
  if (response.statusCode !== 201) throw new Error(`Session bootstrap failed: ${response.statusCode} ${response.body}`);
  const session = response.json<{ id: string; csrfToken: string }>();
  return { authorization: `Bearer ${session.id}`, "x-stream-jams-csrf": session.csrfToken };
}

/** The smallest build the web shell accepts: an entry, its stylesheet and one chunk per page. */
export async function writeStubWebBuild(homeDirectory: string): Promise<string> {
  const webBuildDirectory = join(homeDirectory, "web-dist");
  await mkdir(join(webBuildDirectory, ".vite"), { recursive: true });
  await mkdir(join(webBuildDirectory, "assets"));
  await writeFile(join(webBuildDirectory, "assets", "index-smoke.js"), "console.log('runtime smoke');", "utf8");
  await writeFile(join(webBuildDirectory, "assets", "index-smoke.css"), "body { color: black; }", "utf8");
  const pages = { "src/App.tsx": "management", "src/operator/OperatorApp.tsx": "operator", "src/overlay/OverlayApp.tsx": "overlay" };
  for (const name of Object.values(pages)) await writeFile(join(webBuildDirectory, "assets", `${name}-smoke.js`), "export {};", "utf8");
  await writeFile(join(webBuildDirectory, ".vite", "manifest.json"), JSON.stringify({
    "index.html": { file: "assets/index-smoke.js", isEntry: true, css: ["assets/index-smoke.css"], dynamicImports: Object.keys(pages) },
    ...Object.fromEntries(Object.entries(pages).map(([src, name]) => [src, { file: `assets/${name}-smoke.js`, src, isDynamicEntry: true, imports: ["index.html"] }]))
  }), "utf8");
  return webBuildDirectory;
}
