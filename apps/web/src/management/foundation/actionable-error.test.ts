import { afterEach, expect, it, vi } from "vitest";
import { ManagementHttpError } from "../management-http-client.js";
import { actionableError } from "./actionable-error.js";

afterEach(() => vi.restoreAllMocks());

const generated = expect.stringMatching(/^ui-[a-z0-9]+-[a-z0-9]+$/u);

it.each([
  {
    name: "server reference and next step",
    error: new ManagementHttpError("Storage unavailable", "UNAVAILABLE", "fixture-ref", "Restart the local service."),
    expected: { cause: "Storage unavailable", referenceId: "fixture-ref", nextStep: "Restart the local service." }
  },
  {
    name: "missing reference and next step",
    error: new ManagementHttpError("Storage unavailable", "UNAVAILABLE", null),
    expected: { cause: "Storage unavailable", referenceId: generated, nextStep: "Retry" }
  },
  {
    name: "blank server fields",
    error: Object.assign(new Error("Offline"), { referenceId: " ", nextStep: "" }),
    expected: { cause: "Offline", referenceId: generated, nextStep: "Retry" }
  },
  {
    name: "non-Error cause",
    error: "socket closed",
    expected: { cause: "The request failed for an unknown reason.", referenceId: generated, nextStep: "Retry" }
  },
  {
    name: "deliberately missing cause",
    error: null,
    expected: { cause: null, referenceId: generated, nextStep: "Retry" }
  },
  {
    name: "plain object with a server reference",
    error: { referenceId: "err_object", nextStep: "Open Settings." },
    expected: { cause: "The request failed for an unknown reason.", referenceId: "err_object", nextStep: "Open Settings." }
  }
])("builds an actionable error from $name", ({ error, expected }) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const result = actionableError(error, "Save failed", "Retry");
  expect(result).toMatchObject({ summary: "Save failed", severity: "error", ...expected });
  expect(result.correction).toEqual({ label: "Open Diagnostics", route: `/manage/diagnostics?reference=${encodeURIComponent(result.referenceId)}` });
  expect(log).toHaveBeenCalledExactlyOnceWith(`[${result.referenceId}] Save failed`, error);
});
