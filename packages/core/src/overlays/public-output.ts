/** Public sources are a bounded inventory; historical/private vocabulary stays readable. */
export function isOrdinaryOverlayOutput(input: {
  readonly scope: unknown;
  readonly purpose: unknown;
  readonly moduleId: unknown;
  readonly targetProfileId?: unknown;
}, allowLegacyProfileless = false): boolean {
  if (input.scope !== "module" || input.purpose !== "live") return false;
  const profile = input.targetProfileId ?? null;
  if (input.moduleId === "alerts" || input.moduleId === "music" || input.moduleId === "timers" || input.moduleId === "data-overlays") {
    return profile === "landscape" || profile === "vertical" || (allowLegacyProfileless && profile === null);
  }
  return (input.moduleId === "videos" || input.moduleId === "screen-effects") && profile === null;
}

/** Retired public output families whose old URLs still reach the local service. */
export type RetiredOverlayOutputKind = "module-test" | "unified";

/** Classifies a request for a retired test or unified output; ordinary or merely malformed requests return null. */
export function classifyRetiredOverlayOutput(input: { readonly scope: unknown; readonly purpose: unknown }): RetiredOverlayOutputKind | null {
  if (input.scope === "unified") return "unified";
  return input.purpose === "test" ? "module-test" : null;
}

/** Key-free paths for the browser-source offline fallback; the worker's default scope is its own directory. */
export const overlayOfflineFallback = {
  workerPath: "/overlay/offline-worker.js",
  fallbackPath: "/overlay/offline-fallback",
  scope: "/overlay/",
  navigationPrefix: "/overlay/modules/",
  cachePrefix: "stream-jams-overlay-offline-",
  cacheName: "stream-jams-overlay-offline-v1"
} as const;
