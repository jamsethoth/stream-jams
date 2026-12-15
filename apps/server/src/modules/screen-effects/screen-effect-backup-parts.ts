import { effectBindingIdentity, effectBindingSchema, effectVariantSchema, screenEffectSetSchema } from "@stream-jams/core";
import type { BackupPart } from "../backup/backup-part.js";
import { SqliteEffectRepository } from "./sqlite-effect-repository.js";

export const screenEffectBackupPart: BackupPart = {
  together: missing => `Screen Effects backup tables are incomplete; missing: ${missing.join(", ")}.`,
  tables: [
    { name: "screen_effects", columns: ["id", "schema_version", "name", "enabled", "description", "category", "priority", "cooldown_seconds", "updated_at"], optional: true },
    { name: "screen_effect_variants", columns: ["id", "effect_id", "position", "kind", "enabled", "weight", "document_json", "visual_asset_id", "sound_asset_id"], orderBy: ["effect_id", "position", "id"], json: ["document_json"], optional: true },
    { name: "screen_effect_bindings", columns: ["id", "effect_id", "position", "kind", "canonical_identity", "document_json"], orderBy: ["effect_id", "position", "id"], json: ["document_json"], optional: true },
    { name: "screen_effect_audio_routes", columns: ["variant_id", "route_id", "position"], orderBy: ["variant_id", "position", "route_id"], optional: true },
    { name: "module_playback_settings", columns: ["module_id", "paused", "cooldown_seconds", "updated_at"], optional: true }
  ],
  check(scratch) {
    if (scratch.tables.screen_effects === undefined) return;
    // The columns must repeat what the document says. Saving the effect again would prove that too, but a save refuses
    // an image that was replaced by a GIF, which the app allows, and then a healthy install could not export.
    const reported = new Set<unknown>();
    const compare = (at: string, effectId: unknown, columns: readonly unknown[], document: readonly unknown[]) => {
      if (JSON.stringify(columns) === JSON.stringify(document)) return;
      scratch.errors.push(`${at} does not match its document JSON.`);
      reported.add(effectId);
    };
    const routes = [...scratch.tables.screen_effect_audio_routes ?? []].sort((left, right) => Number(left.position) - Number(right.position));
    for (const { at, row } of scratch.rows("screen_effect_variants")) {
      const variant = scratch.attempt(`${at}.document_json`, () => {
        const document = JSON.parse(String(row.document_json)) as Record<string, unknown>;
        delete document.kind;
        return effectVariantSchema.parse(document);
      });
      if (variant === null) { reported.add(row.effect_id); continue; }
      compare(at, row.effect_id, [row.id, row.enabled, row.weight, row.visual_asset_id, row.sound_asset_id],
        [variant.id, variant.enabled ? 1 : 0, variant.weight, variant.visual?.assetId ?? null, variant.sound?.assetId ?? null]);
      compare(`${at} audio route list`, row.effect_id, routes.filter(route => route.variant_id === row.id).map(route => route.route_id), variant.outputs.deviceRouteIds);
    }
    for (const { at, row } of scratch.rows("screen_effect_bindings")) {
      const binding = scratch.attempt(`${at}.document_json`, () => effectBindingSchema.parse(JSON.parse(String(row.document_json))));
      if (binding === null) { reported.add(row.effect_id); continue; }
      compare(at, row.effect_id, [row.id, row.kind, row.canonical_identity], [binding.id, binding.selector.match.kind, effectBindingIdentity(binding)]);
    }
    const effects = new SqliteEffectRepository(scratch.database.connection);
    for (const { at, row } of scratch.rows("screen_effects")) {
      if (row.enabled !== 0) scratch.errors.push(`${at} must be disabled in a portable backup.`);
      // The whole effect would only repeat a fault already reported for one of its variants or bindings.
      if (!reported.has(row.id)) scratch.attempt(at, () => effects.findSync(String(row.id)));
    }
    const modules = (scratch.tables.module_playback_settings ?? []).map(row => String(row.module_id)).sort();
    if (modules.join() !== "alerts,screen-effects") scratch.errors.push("module_playback_settings must contain exactly one Alerts and one Screen Effects row.");
  }
};

/** Loads after the effects: an insert trigger puts each new effect in the default set, and the archive replaces that. */
export const screenEffectSetBackupPart: BackupPart = {
  together: () => "Screen Effect set and membership tables must both be present.",
  tables: [
    {
      name: "screen_effect_sets",
      columns: ["id", "name", "active"],
      optional: true,
      duplicate: { name: () => "duplicates another Screen Effect set name", active: () => "is a second active Screen Effect set; only one can be active" }
    },
    {
      name: "screen_effect_set_memberships",
      columns: ["effect_id", "set_id"],
      optional: true,
      duplicate: { effect_id: () => "puts the same Screen Effect in a second set" }
    }
  ],
  check(scratch) {
    // Names need no check here. The app and the schema both ignore case for ASCII only, so "ÉTÉ" and "été" may coexist.
    const { screen_effect_sets: sets, screen_effect_set_memberships: memberships, screen_effects: effects } = scratch.tables;
    if (sets === undefined || memberships === undefined) return;
    for (const { at, row } of scratch.rows("screen_effect_sets")) scratch.attempt(at, () => screenEffectSetSchema.parse({ id: row.id, name: row.name, active: row.active === 1, effectIds: [] }));
    if (!sets.some(row => row.active === 1)) scratch.errors.push("Screen Effect sets must have exactly one active set.");
    const members = new Set(memberships.map(row => row.effect_id));
    if ((effects ?? []).some(row => !members.has(row.id))) scratch.errors.push("Every Screen Effect must belong to exactly one set.");
  }
};
