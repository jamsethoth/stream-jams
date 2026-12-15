import type { ActionableManagementError } from "@stream-jams/core";

/** Preserve server correction context at the management presentation boundary; every result carries a reference and a Diagnostics link. */
export function actionableError(error: unknown, summary: string, nextStep: string): ActionableManagementError & { readonly referenceId: string } {
  const referenceId = readString(error, "referenceId") ?? `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  console.error(`[${referenceId}] ${summary}`, error);
  return {
    summary,
    // null is a caller's deliberate "no cause" (a local condition), not a thrown value.
    cause: error instanceof Error ? error.message : error === null ? null : "The request failed for an unknown reason.",
    nextStep: readString(error, "nextStep") ?? nextStep,
    severity: "error",
    occurredAt: new Date().toISOString(),
    referenceId,
    correction: { label: "Open Diagnostics", route: `/manage/diagnostics?reference=${encodeURIComponent(referenceId)}` }
  };
}

function readString(error: unknown, property: "referenceId" | "nextStep"): string | null {
  if (typeof error !== "object" || error === null || !(property in error)) return null;
  const value = (error as Record<string, unknown>)[property];
  return typeof value === "string" && value.trim() !== "" ? value : null;
}
