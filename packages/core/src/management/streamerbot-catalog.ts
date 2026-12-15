import { z } from "zod";
import { safeStreamerBotIdentitySchema, streamerBotCatalogLimits } from "./contracts.js";

// Server-only (the protocol client); a subpath export keeps it out of the web bundles.

// A raw identity must already be what the management contracts keep: trimming would rename an event or merge two sources.
const rawStreamerBotIdentitySchema = z.string()
  .refine((value) => value === value.trim(), "Streamer.bot event identities cannot start or end with whitespace")
  .pipe(safeStreamerBotIdentitySchema);

/**
 * The `GetEvents` events map. Source and per-source counts are checked before any event type is read, so an
 * oversized catalog is rejected without per-item work; then every identity must be safe and bounded. An own
 * `__proto__` key is refused because the record parser would drop it unvalidated.
 */
export const streamerBotEventsMapSchema = z.custom<unknown>((value) => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return true; // the record schema rejects it
  const sourceKeys = Object.keys(value);
  return sourceKeys.length <= streamerBotCatalogLimits.sources && sourceKeys.every((sourceKey) => {
    const eventTypes: unknown = (value as Record<string, unknown>)[sourceKey];
    return !Array.isArray(eventTypes) || eventTypes.length <= streamerBotCatalogLimits.eventTypesPerSource;
  });
}, { params: { streamerBotCatalogBounds: true }, error: "Streamer.bot catalog exceeds the supported bounds" })
  .pipe(z.custom<unknown>(
    (value) => typeof value !== "object" || value === null || !Object.hasOwn(value, "__proto__"),
    "Streamer.bot catalog cannot use the __proto__ key"
  ))
  // An empty source is harmless and has nothing to subscribe to; the management catalog leaves it out.
  .pipe(z.record(rawStreamerBotIdentitySchema, z.array(rawStreamerBotIdentitySchema)));

/** Tells a `GetEvents` map over the catalog bounds apart from a malformed one. */
export function isStreamerBotCatalogBoundsError(error: z.ZodError): boolean {
  return error.issues.some((issue) => issue.code === "custom" && issue.params?.streamerBotCatalogBounds === true);
}
