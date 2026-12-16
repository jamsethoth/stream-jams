import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { testPort } from "../config/runtime-profile.js";
import type { RuntimeCompositionInternals } from "../runtime/runtime-composition.js";
import { RecordingCredentialAdapter } from "./runtime-fakes.js";
import { createRuntimeFixture } from "./runtime-fixture.js";
import { useRuntimeFixture } from "./use-runtime-fixture.js";

it("starts every runtime in the test profile, on its own home, the test port and the run's credential prefix", async () => {
  const credentialAdapter = new RecordingCredentialAdapter();
  const fixture = await useRuntimeFixture({ credentialAdapter, environment: { STREAM_JAMS_PROFILE: "production" } });
  const composition = await fixture.compose();

  const config = await composition.configStore.readConfig();
  expect(config.server.port).toBe(testPort);
  expect(config.storage.dataDirectory).toBe(join(fixture.homeDirectory, "data"));
  expect(JSON.parse(await readFile(join(fixture.homeDirectory, "data", "profile.json"), "utf8"))).toMatchObject({ profile: "test" });
  const services = credentialAdapter.operations.map(operation => operation.service);
  expect(services.length).toBeGreaterThan(0);
  expect(process.env.STREAM_JAMS_KEYRING_PREFIX).toMatch(/^stream-jams-test-/u);
  expect(services.every(service => service.startsWith(`${process.env.STREAM_JAMS_KEYRING_PREFIX}:`))).toBe(true);
});

let failed: { readonly homeDirectory: string; readonly composition: RuntimeCompositionInternals } | undefined;

// it.fails passes because the test throws; the next test checks what the fixture left behind.
it.fails("fails with a runtime still open", async () => {
  const fixture = await useRuntimeFixture();
  failed = { homeDirectory: fixture.homeDirectory, composition: await fixture.compose() };
  throw new Error("This test fails on purpose");
});

it("closes the runtime and deletes its home after a failed test", () => {
  expect(failed).toBeDefined();
  expect(() => failed!.composition.database.connection.prepare("SELECT 1")).toThrow();
  expect(existsSync(failed!.homeDirectory)).toBe(false);
});

it("closes every runtime before deleting the home, and reports one that fails to close", async () => {
  const fixture = await createRuntimeFixture();
  const failing = await fixture.compose();
  const other = await fixture.compose();
  const close = failing.close;
  vi.spyOn(failing, "close").mockImplementation(async () => { await close(); throw new Error("close failed"); });

  await expect(fixture.close()).rejects.toMatchObject({ errors: [expect.objectContaining({ message: "close failed" })] });
  expect(() => other.database.connection.prepare("SELECT 1")).toThrow();
  expect(existsSync(fixture.homeDirectory)).toBe(false);
});
