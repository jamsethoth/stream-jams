import { onTestFinished } from "vitest";
import { createRuntimeFixture, type RuntimeFixtureOptions } from "./runtime-fixture.js";

/** A runtime fixture that closes its runtimes and deletes its home when the test ends, pass or fail. */
export async function useRuntimeFixture(options: RuntimeFixtureOptions = {}) {
  const fixture = await createRuntimeFixture(options);
  onTestFinished(fixture.close);
  return fixture;
}

/** The common case: one composed runtime for the running test. */
export async function composeTestRuntime(options: RuntimeFixtureOptions = {}) {
  return (await useRuntimeFixture(options)).compose();
}
