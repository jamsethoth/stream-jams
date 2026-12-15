import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import {
  dataOverlayBackupTables,
  dataOverlayStateSchema,
  dataTemplateCatalogSchema,
  bundledDataTemplates,
  alertCollectionSchema,
  isOrdinaryOverlayOutput,
  eventBusReplayAgeDefaultSeconds,
  eventBusSettingsSchema,
  parseStoredAlertEditorDocument,
  audioOutputRouteSchema,
  surfaceConfigurationSchema,
  alertRuleExternalIdentityIssue,
  alertRuleSchema,
  assetMetadataUpdateInputSchema,
  effectBindingIdentity,
  effectBindingSchema,
  effectVariantSchema,
  normalizeModerationSettings,
  assetRecordSchema,
  overlayPurposeSchema,
  overlayModuleConfigSchema,
  musicModuleConfigSchema,
  collectMusicAssetReferences,
  providerCapabilitySchema,
  providerConnectionStateSchema,
  providerIntakeStateSchema,
  providerKindSchema,
  providerSetupInputSchema,
  registeredProviderDetailSchema,
  screenEffectDocumentSchema,
  screenEffectSetSchema,
  targetProfileIdSchema,
  timerDefinitionSchema,
  timersOverlayModuleConfigSchema,
  currentVideosModuleConfigSchema,
  type ConfigurationBackupArchive,
  type ConfigurationBackupOutput,
  type ModerationSettings
} from "@stream-jams/core";
import { validateMusicCss } from "@stream-jams/core/music-style-policy";
import { runInTransaction } from "../db/database.js";
import { isTimerAssetCompatible } from "../timers/timer-asset-role.js";
import type { ConfigurationSnapshotRepository } from "./configuration-backup-service.js";

type BackupConfiguration = ConfigurationBackupArchive["configuration"];
type BackupRow = Record<string, unknown>;

interface TableDefinition {
  readonly name: string;
  readonly columns: readonly string[];
  readonly orderBy: readonly string[];
  readonly jsonColumns?: readonly string[];
  readonly select?: string;
}

const tableDefinitions = [
  table("overlay_module_config", ["module_id", "enabled", "config_json", "updated_at"], ["module_id"], ["config_json"]),
  table("overlay_surfaces", ["id", "kind", "configuration_json", "updated_at"], ["id"], ["configuration_json"]),
  table("alert_collections", ["id", "name", "enabled"], ["id"]),
  table("alert_rules", ["id", "name", "event_type", "enabled", "cooldown_seconds", "priority", "external_identity_json"], ["id"], ["external_identity_json"]),
  table("asset_metadata", ["id", "original_file_name", "media_type", "mime_type", "size_bytes", "checksum", "duration_ms"], ["id"]),
  table(
    "provider_registrations",
    ["id", "name", "kind", "capability", "non_secret_config_json", "active", "connection_state", "intake_state", "validated_at", "error_json", "available_voices_json", "tts_safety_json", "created_at", "updated_at"],
    ["capability", "name", "id"],
    ["non_secret_config_json", "available_voices_json", "tts_safety_json"],
    `SELECT id, name, kind, capability, non_secret_config_json, active,
            'disconnected' AS connection_state,
            CASE WHEN capability = 'event-source' THEN 'inactive' ELSE NULL END AS intake_state,
            NULL AS validated_at, NULL AS error_json, '[]' AS available_voices_json,
            tts_safety_json, created_at, updated_at
     FROM provider_registrations`
  ),
  table("alert_rule_collections", ["rule_id", "collection_id"], ["rule_id", "collection_id"]),
  table("alert_rule_conditions", ["rule_id", "position", "field", "operator", "value_json"], ["rule_id", "position"], ["value_json"]),
  table("alert_variants", ["id", "rule_id", "name", "enabled", "weight", "visual_asset_id", "audio_asset_id", "text_template", "tts_config_json", "duration_ms", "layout_json", "conditions_json", "priority", "variant_order"], ["rule_id", "variant_order", "id"], ["tts_config_json", "layout_json", "conditions_json"]),
  table("alert_set_metadata", ["set_id", "starter", "starter_review_state"], ["set_id"]),
  table("alert_rule_management_metadata", ["rule_id", "provider_kind", "review_state", "target_profile_ids_json"], ["rule_id"], ["target_profile_ids_json"]),
  table("asset_library_metadata", ["asset_id", "display_name", "tags_json", "created_at", "updated_at"], ["asset_id"], ["tags_json"]),
  table("audio_output_routes", ["id", "name", "device_id", "device_label", "auto_follow_device_name"], ["id"], [],
    "SELECT id, name, NULL AS device_id, NULL AS device_label, 0 AS auto_follow_device_name FROM audio_output_routes"),
  table("timer_definitions", ["id", "label", "duration_ms", "icon_asset_id", "start_audio_asset_id", "end_audio_asset_id", "browser_source", "created_at", "updated_at", "event_rules_json"], ["id"], ["event_rules_json"]),
  table("timer_audio_routes", ["timer_id", "route_id", "position"], ["timer_id", "position", "route_id"]),
  table("screen_effect_sets", ["id", "name", "active"], ["id"]),
  table("screen_effects", ["id", "schema_version", "name", "enabled", "description", "category", "priority", "cooldown_seconds", "updated_at"], ["id"]),
  table("screen_effect_set_memberships", ["effect_id", "set_id"], ["effect_id"]),
  table("screen_effect_variants", ["id", "effect_id", "position", "kind", "enabled", "weight", "document_json", "visual_asset_id", "sound_asset_id"], ["effect_id", "position", "id"], ["document_json"]),
  table("screen_effect_bindings", ["id", "effect_id", "position", "kind", "canonical_identity", "document_json"], ["effect_id", "position", "id"], ["document_json"]),
  table("screen_effect_audio_routes", ["variant_id", "route_id", "position"], ["variant_id", "position", "route_id"]),
  table("module_playback_settings", ["module_id", "paused", "cooldown_seconds", "updated_at"], ["module_id"]),
  table("event_bus_settings", ["id", "replay_age_seconds", "updated_at"], ["id"]),
  table("alert_editor_documents", ["alert_id", "document_json", "updated_at"], ["alert_id"], ["document_json"]),
  table("data_overlay_meta", ["id", "revision"], ["id"]),
  table("data_reset_groups", ["id", "name_key", "document"], ["id"], ["document"]),
  table("data_values", ["id", "name_key", "reset_group_id", "document"], ["id"], ["document"]),
  table("data_goals", ["id", "name_key", "value_id", "document"], ["id"], ["document"]),
  table("data_canvases", ["id", "name_key", "document"], ["id"], ["document"]),
  table("data_pins", ["value_id", "position"], ["position"]),
  table("data_element_refs", ["canvas_id", "element_id", "value_id", "goal_id", "asset_id"], ["canvas_id", "element_id"]),
  table("data_templates", ["id", "name_key", "document"], ["id"], ["document"]),
  table(
    "alert_moderation_settings",
    [
      "id",
      "rendered_max_length",
      "rendered_blocked_terms_json",
      "rendered_strip_urls",
      "tts_max_length",
      "tts_blocked_terms_json",
      "tts_strip_urls"
    ],
    ["id"],
    ["rendered_blocked_terms_json", "tts_blocked_terms_json"]
  )
] as const satisfies readonly TableDefinition[];

const definitionsByName = new Map(tableDefinitions.map((definition) => [definition.name, definition]));
const nullableJsonColumns = new Set(["tts_config_json", "tts_safety_json", "external_identity_json"]);
const legacyAlertSetProfileColumns = new Set([
  "landscape_enabled",
  "landscape_review_state",
  "vertical_enabled",
  "vertical_review_state"
]);
const restorePointMarker = Symbol("configuration-restore-point");

interface SqliteConfigurationRestorePoint {
  readonly marker: typeof restorePointMarker;
  readonly tables: Readonly<Record<string, readonly BackupRow[]>>;
}

export class SqliteConfigurationSnapshotRepository implements ConfigurationSnapshotRepository {
  constructor(private readonly connection: DatabaseSync) {}

  snapshot(): Omit<BackupConfiguration, "appConfig"> {
    const tables: BackupConfiguration["tables"] = {};
    for (const definition of tableDefinitions) {
      const select = definition.select ?? `SELECT ${definition.columns.join(", ")} FROM ${definition.name}`;
      const rows = this.connection.prepare(`${select} ORDER BY ${definition.orderBy.join(", ")}`).all();
      tables[definition.name] = rows.filter(row => definition.name !== "overlay_surfaces" || (row as Record<string, unknown>).kind !== "unified-browser").map(row => {
        const record = toPlainRecord(row);
        if (definition.name === "overlay_surfaces") return portableSurfaceRow(record);
        if (definition.name === "screen_effects") return { ...record, enabled: 0 };
        return record;
      });
    }

    if (validateProviderConnections(tables).length > 0) {
      throw new Error("Provider connection settings require replacement before backup export.");
    }
    const providerReconnectMetadata = this.connection
      .prepare("SELECT id, name, kind FROM provider_registrations ORDER BY capability, name, id")
      .all()
      .map((row) => {
        const record = toPlainRecord(row);
        return { id: String(record.id), name: String(record.name), kind: providerKindSchema.parse(record.kind) };
      });
    const overlayOutputs = this.connection
      .prepare(
        `SELECT DISTINCT overlay_id, scope, module_id, purpose, target_profile_id
         FROM overlay_keys
         WHERE revoked_at IS NULL AND (module_id IS NOT 'videos' OR purpose <> 'test')
         ORDER BY overlay_id, scope, module_id, target_profile_id, purpose`
      )
      .all()
      .map(mapOutput).filter(output => isOrdinaryOverlayOutput(output));
    return { tables, providerReconnectMetadata, overlayOutputs };
  }

  captureRestorePoint(): SqliteConfigurationRestorePoint {
    return {
      marker: restorePointMarker,
      tables: Object.fromEntries(
        [...tableDefinitions.map((definition) => definition.name), "overlay_keys", "twitch_accounts", "timer_automation_credential", "automation_grants"].map((name) => [
          name,
          this.connection.prepare(`SELECT * FROM ${name}`).all().map(toPlainRecord)
        ])
      )
    };
  }

  restoreRestorePoint(restorePoint: unknown): void {
    if (!isSqliteRestorePoint(restorePoint)) {
      throw new TypeError("Configuration restore point is invalid");
    }

    runInTransaction(this.connection, () => {
      this.connection.prepare("DELETE FROM overlay_keys").run();
      this.connection.prepare("DELETE FROM twitch_accounts").run();
      this.connection.prepare("DELETE FROM timer_automation_credential").run();
      this.connection.prepare("DELETE FROM automation_grants").run();
      for (const definition of [...tableDefinitions].reverse()) {
        this.connection.prepare(`DELETE FROM ${definition.name}`).run();
      }
      for (const definition of tableDefinitions) {
        insertCapturedRows(this.connection, definition.name, restorePoint.tables[definition.name] ?? []);
      }
      insertCapturedRows(this.connection, "overlay_keys", restorePoint.tables.overlay_keys ?? []);
      insertCapturedRows(this.connection, "twitch_accounts", restorePoint.tables.twitch_accounts ?? []);
      insertCapturedRows(this.connection, "timer_automation_credential", restorePoint.tables.timer_automation_credential ?? []);
      insertCapturedRows(this.connection, "automation_grants", restorePoint.tables.automation_grants ?? []);
    });
  }

  validate(configuration: BackupConfiguration): readonly string[] {
    const errors: string[] = [];
    const tableNames = Object.keys(configuration.tables);
    errors.push(...validateEffectSets(configuration.tables));
    errors.push(...validateDataOverlayTables(configuration.tables));
    errors.push(...validateDataTemplateTables(configuration.tables));
    const presentScreenEffectTables = [...screenEffectTableNames].filter((name) => configuration.tables[name] !== undefined);
    if (presentScreenEffectTables.length > 0 && presentScreenEffectTables.length !== screenEffectTableNames.size) {
      const missing = [...screenEffectTableNames].filter((name) => configuration.tables[name] === undefined);
      errors.push(`Screen Effects backup tables are incomplete; missing: ${missing.join(", ")}.`);
    }
    for (const name of tableNames) {
      if (!definitionsByName.has(name)) errors.push(`Unknown backup table "${name}".`);
    }
    for (const definition of tableDefinitions) {
      const rows = configuration.tables[definition.name];
      if (rows === undefined) {
        if (dataOverlayBackupTables.some(name => name === definition.name)) continue;
        if (definition.name === "data_templates") continue;
        if (definition.name === "overlay_surfaces" || screenEffectTableNames.has(definition.name) || definition.name === "screen_effect_sets" || definition.name === "screen_effect_set_memberships" || definition.name === "event_bus_settings") continue;
        errors.push(`Required backup table "${definition.name}" is missing.`);
        continue;
      }
      for (const [index, row] of rows.entries()) {
        const actualColumns = Object.keys(row).sort();
        const expectedColumns = [...definition.columns].sort();
        const missing = expectedColumns.filter((column) =>
          !actualColumns.includes(column)
          && !(definition.name === "asset_metadata" && column === "duration_ms")
        );
        const extra = actualColumns.filter((column) =>
          !expectedColumns.includes(column)
          && !(definition.name === "alert_set_metadata" && legacyAlertSetProfileColumns.has(column))
        );
        if (missing.length > 0) errors.push(`${definition.name}[${index}] is missing columns: ${missing.join(", ")}.`);
        if (extra.length > 0) errors.push(`${definition.name}[${index}] contains unsupported columns: ${extra.join(", ")}.`);
        for (const [column, value] of Object.entries(row)) {
          if (value !== null && typeof value !== "string" && typeof value !== "number") {
            errors.push(`${definition.name}[${index}].${column} must be a string, number, or null.`);
          }
        }
        for (const column of definition.jsonColumns ?? []) {
          const value = row[column];
          if (value === null && nullableJsonColumns.has(column)) continue;
          if (typeof value !== "string" || !isJson(value)) errors.push(`${definition.name}[${index}].${column} must contain valid JSON.`);
        }
        if (definition.name === "provider_registrations" && typeof row.non_secret_config_json === "string") {
          const forbiddenPath = findForbiddenSecretField(row.non_secret_config_json);
          if (forbiddenPath !== null) errors.push(`provider_registrations[${index}].non_secret_config_json contains a forbidden secret field.`);
        }
      }
    }
    errors.push(...validateUniqueConstraints(configuration.tables));
    errors.push(...validateReferences(configuration.tables));
    errors.push(...validateDomainRows(configuration.tables));
    errors.push(...validateProviderConnections(configuration.tables));
    for (const [index, output] of configuration.overlayOutputs.entries()) {
      if (!isOrdinaryOverlayOutput(output)) errors.push(`overlayOutputs[${index}] is not an ordinary module/profile source.`);
      if (output.scope !== "unified" && output.scope !== "module") errors.push(`overlayOutputs[${index}].scope is invalid.`);
      if (output.scope === "module" && output.moduleId === null) errors.push(`overlayOutputs[${index}].moduleId is required for module scope.`);
      if (output.scope === "unified" && (output.moduleId !== null || output.targetProfileId !== null)) errors.push(`overlayOutputs[${index}] contains module-only fields for unified scope.`);
    }
    return errors;
  }

  replace(input: { readonly tables: BackupConfiguration["tables"]; readonly assets: readonly import("@stream-jams/core").AssetRecord[] }): void {
    const validationConfiguration: BackupConfiguration = {
      appConfig: {},
      tables: input.tables,
      providerReconnectMetadata: [],
      overlayOutputs: []
    };
    const errors = this.validate(validationConfiguration).filter((error) => !error.startsWith("overlayOutputs"));
    if (errors.length > 0) throw new TypeError(`Invalid backup configuration: ${errors.join(" ")}`);

    runInTransaction(this.connection, () => {
      const currentDataRevision = Number((this.connection.prepare("SELECT revision FROM data_overlay_meta WHERE id = 1").get() as { revision?: unknown } | undefined)?.revision ?? 0);
      this.connection.prepare("DELETE FROM overlay_keys").run();
      this.connection.prepare("DELETE FROM twitch_accounts").run();
      this.connection.prepare("DELETE FROM timer_automation_credential").run();
      this.connection.prepare("DELETE FROM automation_grants").run();
      for (const definition of [...tableDefinitions].reverse()) {
        this.connection.prepare(`DELETE FROM ${definition.name}`).run();
      }
      for (const definition of tableDefinitions) {
        if (definition.name === "data_overlay_meta") {
          // Open Data and Operator pages drop lower revisions, so a restore always moves the revision forward.
          const archivedRevision = Number(input.tables.data_overlay_meta?.[0]?.revision ?? 0);
          insertCapturedRows(this.connection, definition.name, [{ id: 1, revision: Math.max(currentDataRevision, archivedRevision) + 1 }]);
          continue;
        }
        if (definition.name === "screen_effect_sets" && input.tables.screen_effect_sets === undefined) {
          insertCapturedRows(this.connection, definition.name, [{ id: "screen-effects-default", name: "Default", active: 1 }]);
          continue;
        }
        if (definition.name === "asset_metadata") {
          for (const asset of input.assets) {
            this.connection.prepare(
              "INSERT INTO asset_metadata (id, original_file_name, media_type, mime_type, size_bytes, checksum, storage_path, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
            ).run(asset.id, asset.originalFileName, asset.mediaType, asset.mimeType, asset.sizeBytes, asset.checksum, asset.storagePath, asset.durationMs);
          }
          continue;
        }
        if (definition.name === "overlay_surfaces") {
          const rows = input.tables.overlay_surfaces ?? [{ id: "desktop:primary", kind: "desktop",
            configuration_json: JSON.stringify({ id: "desktop:primary", kind: "desktop", enabled: false, displayId: null, opacity: 1, layers: [] }),
            updated_at: new Date().toISOString() }];
          for (const row of rows) insertCapturedRows(this.connection, definition.name, [portableSurfaceRow(row)]);
          continue;
        }
        if (definition.name === "alert_moderation_settings") {
          const placeholders = definition.columns.map(() => "?").join(", ");
          const statement = this.connection.prepare(
            `INSERT INTO alert_moderation_settings (${definition.columns.join(", ")}, updated_at) VALUES (${placeholders}, CURRENT_TIMESTAMP)`
          );
          for (const row of input.tables.alert_moderation_settings ?? []) {
            const settings = normalizeModerationSettingsRow(row);
            statement.run(
              row.id as SQLInputValue,
              settings.renderedText.maxLength,
              JSON.stringify(settings.renderedText.blockedTerms),
              settings.renderedText.stripUrls ? 1 : 0,
              settings.ttsText.maxLength,
              JSON.stringify(settings.ttsText.blockedTerms),
              settings.ttsText.stripUrls ? 1 : 0
            );
          }
          continue;
        }
        if (definition.name === "event_bus_settings") {
          // Backups from before the setting existed restore the default replay age.
          insertCapturedRows(this.connection, definition.name, input.tables.event_bus_settings
            ?? [{ id: 1, replay_age_seconds: eventBusReplayAgeDefaultSeconds, updated_at: new Date().toISOString() }]);
          continue;
        }
        if (definition.name === "module_playback_settings") {
          const rows = input.tables.module_playback_settings ?? ["alerts", "screen-effects"].map((moduleId) => ({
            module_id: moduleId,
            paused: 0,
            cooldown_seconds: 0,
            updated_at: new Date().toISOString()
          }));
          insertCapturedRows(this.connection, definition.name, rows);
          continue;
        }
        const placeholders = definition.columns.map(() => "?").join(", ");
        const statement = this.connection.prepare(`INSERT ${definition.name === "screen_effect_set_memberships" ? "OR REPLACE " : ""}INTO ${definition.name} (${definition.columns.join(", ")}) VALUES (${placeholders})`);
        for (const row of input.tables[definition.name] ?? []) {
          statement.run(...definition.columns.map((column) => {
            if (definition.name === "alert_editor_documents" && column === "document_json") {
              return JSON.stringify(parseStoredAlertEditorDocument(parseJsonValue(row[column])));
            }
            if (definition.name === "screen_effects" && column === "enabled") return 0;
            if (definition.name === "data_canvases" && column === "document") {
              return JSON.stringify({ ...JSON.parse(String(row.document)), enabled: false });
            }
            return row[column] as SQLInputValue;
          }));
        }
      }
    });
  }
}

const screenEffectTableNames = new Set([
  "screen_effects",
  "screen_effect_variants",
  "screen_effect_bindings",
  "screen_effect_audio_routes",
  "module_playback_settings"
]);

function validateEffectSets(tables: BackupConfiguration["tables"]): string[] {
  const sets = tables.screen_effect_sets;
  const members = tables.screen_effect_set_memberships;
  if (sets === undefined && members === undefined) return [];
  if (sets === undefined || members === undefined) return ["Screen Effect set and membership tables must both be present."];
  const errors: string[] = [];
  if (sets.filter((set) => set.active === 1).length !== 1) errors.push("Screen Effect sets must have exactly one active set.");
  const ids = new Set<unknown>();
  const names = new Set<string>();
  for (const set of sets) {
    if (!screenEffectSetSchema.safeParse({ ...set, active: sqlBoolean(set.active), effectIds: [] }).success) errors.push("Screen Effect set is invalid.");
    const name = String(set.name).toLowerCase();
    if (ids.has(set.id) || names.has(name)) errors.push("Screen Effect set IDs and names must be unique.");
    ids.add(set.id);
    names.add(name);
  }
  const effectIds = new Set((tables.screen_effects ?? []).map((effect) => effect.id));
  const seen = new Set<unknown>();
  for (const member of members) {
    if (!ids.has(member.set_id) || !effectIds.has(member.effect_id) || seen.has(member.effect_id)) errors.push("Screen Effect set membership is invalid or duplicated.");
    seen.add(member.effect_id);
  }
  if ([...effectIds].some((id) => !seen.has(id))) errors.push("Every Screen Effect must belong to exactly one set.");
  return errors;
}

function isSqliteRestorePoint(value: unknown): value is SqliteConfigurationRestorePoint {
  return typeof value === "object" && value !== null && "marker" in value && value.marker === restorePointMarker && "tables" in value;
}

function portableSurfaceRow(row: BackupRow): BackupRow {
  const config = surfaceConfigurationSchema.parse(JSON.parse(String(row.configuration_json)));
  return { ...row, configuration_json: JSON.stringify(config.kind === "desktop" ? {
    ...config,
    enabled: false,
    displayId: null,
    displayLabel: null,
    autoFollowDisplayName: false
  } : config) };
}

function insertCapturedRows(connection: DatabaseSync, tableName: string, rows: readonly BackupRow[]): void {
  for (const row of rows) {
    const columns = Object.keys(row);
    if (columns.length === 0 || columns.some((column) => !/^[a-z_]+$/u.test(column))) {
      throw new TypeError(`Restore point for ${tableName} contains invalid columns`);
    }
    const placeholders = columns.map(() => "?").join(", ");
    connection.prepare(`INSERT ${tableName === "screen_effect_set_memberships" ? "OR REPLACE " : ""}INTO ${tableName} (${columns.join(", ")}) VALUES (${placeholders})`)
      .run(...columns.map((column) => row[column] as SQLInputValue));
  }
}

function table(
  name: string,
  columns: readonly string[],
  orderBy: readonly string[],
  jsonColumns?: readonly string[],
  select?: string
): TableDefinition {
  return { name, columns, orderBy, ...(jsonColumns === undefined ? {} : { jsonColumns }), ...(select === undefined ? {} : { select }) };
}

function toPlainRecord(row: unknown): BackupRow {
  return Object.fromEntries(Object.entries(row as Record<string, unknown>));
}

function mapOutput(row: unknown): ConfigurationBackupOutput {
  const record = toPlainRecord(row);
  return {
    overlayId: String(record.overlay_id),
    scope: String(record.scope),
    moduleId: record.module_id === null ? null : String(record.module_id),
    purpose: overlayPurposeSchema.parse(record.purpose),
    targetProfileId: targetProfileIdSchema.nullable().parse(record.target_profile_id)
  };
}

function isJson(value: string): boolean {
  try {
    JSON.parse(value);
    return true;
  }
  // error-provenance: allow expected -- failure is intentionally converted to the bounded fallback at this boundary
  catch {
    return false;
  }
}

function findForbiddenSecretField(json: string): string | null {
  try {
    return visitJson(JSON.parse(json) as unknown, []);
  }
  // error-provenance: allow expected -- failure is intentionally converted to the bounded fallback at this boundary
  catch {
    return null;
  }
}

function visitJson(value: unknown, path: readonly string[]): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = visitJson(item, path);
      if (found !== null) return found;
    }
    return null;
  }
  if (value === null || typeof value !== "object") return null;
  for (const [key, nested] of Object.entries(value)) {
    const canonical = key.replace(/[^a-z0-9]/giu, "").toLocaleLowerCase();
    if (/(?:password|credential|token|authorization|secret|routekey|keyhash|rawkey|accesskey)/u.test(canonical)) return [...path, key].join(".");
    const found = visitJson(nested, [...path, key]);
    if (found !== null) return found;
  }
  return null;
}

function validateDataTemplateTables(tables: BackupConfiguration["tables"]): string[] {
  const rows = tables.data_templates ?? [];
  const parsed = dataTemplateCatalogSchema.safeParse({ templates: [...bundledDataTemplates, ...rows.map(row => parseJsonValue(row.document))] });
  if (!parsed.success) return ["Data templates contain invalid documents, duplicate identities/names or unsupported slots."];
  const templates = parsed.data.templates.slice(bundledDataTemplates.length); const errors: string[] = [];
  templates.forEach((template, index) => {
    const row = rows[index]!;
    if (template.origin !== "user" || template.id !== row.id || template.name.trim().toLowerCase() !== row.name_key) errors.push("Data templates contain inconsistent identity/name or a bundled document.");
  });
  return errors;
}

function validateDataOverlayTables(tables: BackupConfiguration["tables"]): string[] {
  const present = dataOverlayBackupTables.filter(name => tables[name] !== undefined);
  if (present.length === 0) return [];
  if (present.length !== dataOverlayBackupTables.length) return ["Data Overlays backup tables are incomplete."];
  const errors: string[] = [];
  const documents = (name: string) => (tables[name] ?? []).map(row => parseJsonValue(row.document));
  const meta = tables.data_overlay_meta!;
  if (meta.length !== 1 || meta[0]?.id !== 1) errors.push("Data Overlays metadata must contain exactly singleton ID 1.");
  const pins = [...tables.data_pins!].sort((a, b) => Number(a.position) - Number(b.position));
  pins.forEach((row, index) => { if (row.position !== index) errors.push("Data Overlays pin positions must be contiguous."); });
  const parsed = dataOverlayStateSchema.safeParse({ revision: meta[0]?.revision,
    resetGroups: documents("data_reset_groups"), values: documents("data_values"), goals: documents("data_goals"),
    canvases: documents("data_canvases"), pinnedValueIds: pins.map(row => row.value_id) });
  if (!parsed.success) return [...errors, "Data Overlays saved state or nested references are invalid."];
  for (const [name, documents] of [
    ["data_reset_groups", parsed.data.resetGroups], ["data_values", parsed.data.values],
    ["data_goals", parsed.data.goals], ["data_canvases", parsed.data.canvases]
  ] as const) {
    const names = new Set<string>();
    documents.forEach((document, index) => {
      const row = tables[name]![index]!;
      const key = document.name.trim().toLowerCase();
      if (names.has(key)) errors.push(`${name} contains duplicate normalized names.`);
      names.add(key);
      if (row.id !== document.id || row.name_key !== key) errors.push(`${name} has inconsistent identity or normalized name.`);
      if ("resetGroupId" in document && row.reset_group_id !== document.resetGroupId) errors.push(`${name} has inconsistent reset group reference.`);
      if ("valueId" in document && row.value_id !== document.valueId) errors.push(`${name} has inconsistent value reference.`);
    });
  }
  const expectedRefs = parsed.data.canvases.flatMap(canvas => canvas.elements.map(element => {
    const binding = element.kind === "text" ? element.binding : element.kind === "progress" ? { kind: "goal" as const, goalId: element.goalId } : null;
    return { canvas_id: canvas.id, element_id: element.id,
      value_id: binding?.kind === "value" ? binding.valueId : null,
      goal_id: binding?.kind === "goal" ? binding.goalId : null,
      asset_id: element.kind === "image" ? element.assetId : null };
  }));
  const key = (row: BackupRow) => JSON.stringify([row.canvas_id, row.element_id, row.value_id, row.goal_id, row.asset_id]);
  if (JSON.stringify(expectedRefs.map(key).sort()) !== JSON.stringify(tables.data_element_refs!.map(key).sort())) {
    errors.push("Data Overlays element reference rows do not match saved elements.");
  }
  const assets = new Map((tables.asset_metadata ?? []).map(row => [row.id, row.media_type]));
  for (const canvas of parsed.data.canvases) for (const element of canvas.elements) {
    if (element.kind === "image" && assets.get(element.assetId) !== "image") errors.push(`Data Overlays canvas "${canvas.name}" uses asset "${element.assetId}", which is missing or is not a still image.`);
  }
  return errors;
}

function validateDomainRows(tables: BackupConfiguration["tables"]): readonly string[] {
  const errors: string[] = [];
  const busSettings = tables.event_bus_settings;
  if (busSettings !== undefined && (busSettings.length !== 1 || busSettings[0]?.id !== 1
    || !eventBusSettingsSchema.safeParse({ replayAgeSeconds: busSettings[0]?.replay_age_seconds }).success)) {
    errors.push("event_bus_settings must contain exactly one row with a replay age from 0 to 1800 seconds.");
  }
  for (const [index, row] of (tables.overlay_surfaces ?? []).entries()) {
    const parsed = surfaceConfigurationSchema.safeParse(parseJsonValue(row.configuration_json));
    if (!parsed.success || parsed.data.id !== row.id || parsed.data.kind !== row.kind) {
      errors.push(`overlay_surfaces[${index}] contains invalid surface configuration or identity.`);
    } else if (parsed.data.kind !== "desktop") {
      errors.push(`overlay_surfaces[${index}] is a retired public surface.`);
    } else if (parsed.data.kind === "desktop" && (
      parsed.data.enabled || parsed.data.displayId !== null || parsed.data.displayLabel !== null || parsed.data.autoFollowDisplayName
    )) {
      errors.push(`overlay_surfaces[${index}] must be disabled and unbound in a portable backup.`);
    }
  }

  const moderationRows = tables.alert_moderation_settings ?? [];
  if (moderationRows.length !== 1) {
    errors.push("alert_moderation_settings must contain exactly one row.");
  }
  for (const [index, row] of moderationRows.entries()) {
    const renderedBlockedTerms = parseJsonValue(row.rendered_blocked_terms_json);
    const ttsBlockedTerms = parseJsonValue(row.tts_blocked_terms_json);
    if (
      row.id !== 1 ||
      row.rendered_strip_urls !== 0 && row.rendered_strip_urls !== 1 ||
      row.tts_strip_urls !== 0 && row.tts_strip_urls !== 1 ||
      !Array.isArray(renderedBlockedTerms) ||
      renderedBlockedTerms.some((term) => typeof term !== "string") ||
      !Array.isArray(ttsBlockedTerms) ||
      ttsBlockedTerms.some((term) => typeof term !== "string")
    ) {
      errors.push(`alert_moderation_settings[${index}] contains invalid moderation settings.`);
      if (row.id !== 1) errors.push(`alert_moderation_settings[${index}].id must equal 1.`);
      continue;
    }
    try {
      normalizeModerationSettingsRow(row);
    }
    // error-provenance: allow expected -- failure is intentionally converted to the bounded fallback at this boundary
    catch {
      errors.push(`alert_moderation_settings[${index}] contains invalid moderation settings.`);
    }
  }

  for (const [index, row] of (tables.overlay_module_config ?? []).entries()) {
    pushSchemaError(errors, `overlay_module_config[${index}]`, overlayModuleConfigSchema.safeParse({
      moduleId: row.module_id,
      enabled: sqlBoolean(row.enabled),
      config: parseJsonValue(row.config_json),
      updatedAt: row.updated_at
    }));
    if (row.module_id === "music") {
      const parsed = musicModuleConfigSchema.safeParse(parseJsonValue(row.config_json));
      if (!parsed.success) {
        errors.push(`overlay_module_config[${index}].config_json contains invalid Music configuration.`);
      } else {
        const css = parsed.data.css;
        const validation = validateMusicCss(css.source, css.styleContractVersion);
        if (!validation.valid) errors.push(`overlay_module_config[${index}].config_json contains invalid Music CSS: ${validation.errors[0]?.message ?? "invalid stylesheet"}.`);
      }
    }
    if (row.module_id === "timers") {
      pushSchemaError(errors, `overlay_module_config[${index}].config_json Timer appearance`, timersOverlayModuleConfigSchema.safeParse(parseJsonValue(row.config_json)));
    }
    if (row.module_id === "videos") {
      pushSchemaError(errors, `overlay_module_config[${index}].config_json Videos layout`, currentVideosModuleConfigSchema.safeParse(parseJsonValue(row.config_json)));
    }
  }

  for (const [index, row] of (tables.alert_collections ?? []).entries()) {
    pushSchemaError(errors, `alert_collections[${index}]`, alertCollectionSchema.safeParse({
      id: row.id,
      name: row.name,
      enabled: sqlBoolean(row.enabled)
    }));
  }

  for (const [index, row] of (tables.alert_rules ?? []).entries()) {
    const ruleId = String(row.id);
    const conditions = (tables.alert_rule_conditions ?? [])
      .filter((candidate) => candidate.rule_id === row.id)
      .sort((left, right) => Number(left.position) - Number(right.position))
      .map((condition) => ({
        field: condition.field,
        operator: condition.operator,
        value: parseJsonValue(condition.value_json)
      }));
    const variants = (tables.alert_variants ?? [])
      .filter((candidate) => candidate.rule_id === row.id)
      .sort((left, right) => Number(left.variant_order) - Number(right.variant_order) || String(left.id).localeCompare(String(right.id)))
      .map((variant) => ({
        id: variant.id,
        name: variant.name,
        enabled: sqlBoolean(variant.enabled),
        weight: variant.weight,
        conditions: parseJsonValue(variant.conditions_json),
        priority: variant.priority,
        visualAssetId: variant.visual_asset_id,
        audioAssetId: variant.audio_asset_id,
        textTemplate: variant.text_template,
        ttsConfig: variant.tts_config_json === null ? null : parseJsonValue(variant.tts_config_json),
        durationMs: variant.duration_ms,
        layout: parseJsonValue(variant.layout_json)
      }));
    const rule = {
      id: row.id,
      name: row.name,
      eventType: row.event_type,
      ...(row.external_identity_json === null || row.external_identity_json === undefined
        ? {}
        : { externalIdentity: parseJsonValue(row.external_identity_json) }),
      enabled: sqlBoolean(row.enabled),
      collectionIds: (tables.alert_rule_collections ?? [])
        .filter((candidate) => candidate.rule_id === row.id)
        .map((candidate) => candidate.collection_id),
      conditions,
      variants,
      cooldownSeconds: row.cooldown_seconds,
      priority: row.priority
    };
    const parsedRule = alertRuleSchema.safeParse(rule);
    pushSchemaError(errors, `alert_rules[${index}]`, parsedRule);
    const identityIssue = parsedRule.success ? alertRuleExternalIdentityIssue(parsedRule.data) : null;
    if (identityIssue !== null) errors.push(`alert_rules[${index}]: ${identityIssue}.`);
    if (ruleId.trim() === "") errors.push(`alert_rules[${index}].id must not be empty.`);
  }

  for (const [index, row] of (tables.asset_metadata ?? []).entries()) {
    pushSchemaError(errors, `asset_metadata[${index}]`, assetRecordSchema.safeParse({
      id: row.id,
      originalFileName: row.original_file_name,
      mediaType: row.media_type,
      mimeType: row.mime_type,
      sizeBytes: row.size_bytes,
      checksum: row.checksum,
      storagePath: `backup/${String(row.id)}`,
      durationMs: row.duration_ms ?? null
    }));
  }

  for (const [index, row] of (tables.alert_variants ?? []).entries()) {
    if (!Number.isInteger(row.variant_order) || Number(row.variant_order) < 0) {
      errors.push(`alert_variants[${index}].variant_order must be a non-negative integer.`);
    }
  }

  for (const [index, row] of (tables.provider_registrations ?? []).entries()) {
    const capability = providerCapabilitySchema.safeParse(row.capability);
    const connectionState = providerConnectionStateSchema.safeParse(row.connection_state);
    const intakeState = row.intake_state === null
      ? { success: true as const, data: null }
      : providerIntakeStateSchema.safeParse(row.intake_state);
    const kind = providerKindSchema.safeParse(row.kind);
    if (!capability.success || !connectionState.success || !intakeState.success || !kind.success) {
      errors.push(`provider_registrations[${index}] contains an unsupported provider kind, capability, or runtime state.`);
      continue;
    }
    pushSchemaError(errors, `provider_registrations[${index}]`, registeredProviderDetailSchema.safeParse({
      provider: {
        id: row.id,
        name: row.name,
        kind: kind.data,
        capability: capability.data,
        active: sqlBoolean(row.active),
        connectionState: connectionState.data,
        intakeState: intakeState.data,
        validatedAt: row.validated_at,
        error: row.error_json === null ? null : parseJsonValue(row.error_json),
        usedByAlertCount: 0
      },
      configuration: parseJsonValue(row.non_secret_config_json),
      availableVoices: parseJsonValue(row.available_voices_json),
      ttsSafety: row.tts_safety_json === null ? null : parseJsonValue(row.tts_safety_json)
    }));
  }

  for (const [index, row] of (tables.alert_set_metadata ?? []).entries()) {
    if (
      typeof sqlBoolean(row.starter) !== "boolean" ||
      (row.starter_review_state !== "pending" && row.starter_review_state !== "complete")
    ) {
      errors.push(`alert_set_metadata[${index}] contains an invalid starter review state.`);
    }
  }

  for (const [index, row] of (tables.alert_rule_management_metadata ?? []).entries()) {
    const profiles = parseJsonValue(row.target_profile_ids_json);
    if (
      !providerKindSchema.safeParse(row.provider_kind).success ||
      (row.review_state !== "ready" && row.review_state !== "needs-review") ||
      !Array.isArray(profiles) ||
      profiles.some((profile) => !targetProfileIdSchema.safeParse(profile).success)
    ) {
      errors.push(`alert_rule_management_metadata[${index}] contains invalid provider, review, or target-profile metadata.`);
    }
  }

  for (const [index, row] of (tables.asset_library_metadata ?? []).entries()) {
    pushSchemaError(errors, `asset_library_metadata[${index}]`, assetMetadataUpdateInputSchema.safeParse({
      displayName: row.display_name,
      tags: parseJsonValue(row.tags_json)
    }));
  }

  for (const [index, row] of (tables.audio_output_routes ?? []).entries()) {
    pushSchemaError(errors, `audio_output_routes[${index}]`, audioOutputRouteSchema.safeParse({
      id: row.id, name: row.name, deviceId: row.device_id, deviceLabel: row.device_label,
      autoFollowDeviceName: row.auto_follow_device_name === 1
    }));
    if (row.device_id !== null || row.device_label !== null || row.auto_follow_device_name !== 0) errors.push(`audio_output_routes[${index}] must be unbound in a portable backup.`);
    if (typeof row.name === "string" && row.name !== row.name.trim()) errors.push(`audio_output_routes[${index}].name must be trimmed.`);
  }
  for (const [index, row] of (tables.timer_definitions ?? []).entries()) {
    const deviceRouteIds = (tables.timer_audio_routes ?? [])
      .filter((route) => route.timer_id === row.id)
      .sort((left, right) => Number(left.position) - Number(right.position))
      .map((route) => String(route.route_id));
    pushSchemaError(errors, `timer_definitions[${index}]`, timerDefinitionSchema.safeParse({
      id: row.id,
      label: row.label,
      durationMs: row.duration_ms,
      eventRules: parseJsonValue(row.event_rules_json),
      iconAssetId: row.icon_asset_id,
      startAudioAssetId: row.start_audio_asset_id,
      endAudioAssetId: row.end_audio_asset_id,
      outputs: { browserSource: sqlBoolean(row.browser_source), deviceRouteIds },
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));
  }
  errors.push(...validateScreenEffects(tables));
  const audioRouteIds = new Set((tables.audio_output_routes ?? []).map(row => row.id));
  for (const [index, row] of (tables.alert_editor_documents ?? []).entries()) {
    let document;
    try {
      document = parseStoredAlertEditorDocument(parseJsonValue(row.document_json));
    }
    // error-provenance: allow expected -- failure is intentionally converted to the bounded fallback at this boundary
    catch {
      errors.push(`alert_editor_documents[${index}] failed domain validation.`);
      continue;
    }
    if (document.id !== row.alert_id) {
      errors.push(`alert_editor_documents[${index}].alert_id does not match document_json.id.`);
    }
    if (document.outputs.deviceRouteIds.some(id => !audioRouteIds.has(id))) {
      errors.push(`alert_editor_documents[${index}] references a missing audio route.`);
    }
  }

  return errors;
}

function validateScreenEffects(tables: BackupConfiguration["tables"]): readonly string[] {
  if (tables.screen_effects === undefined) return [];
  const errors: string[] = [];
  const parsedVariants = new Map<string, ReturnType<typeof effectVariantSchema.parse>>();
  for (const [index, row] of (tables.screen_effect_variants ?? []).entries()) {
    const stored = splitStoredEffectVariant(parseJsonValue(row.document_json));
    if (stored.kind !== "default" && stored.kind !== "weighted") {
      errors.push(`screen_effect_variants[${index}].document_json.kind must be default or weighted.`);
      continue;
    }
    const parsed = effectVariantSchema.safeParse(stored.variant);
    if (!parsed.success) {
      pushSchemaError(errors, `screen_effect_variants[${index}].document_json`, parsed);
      continue;
    }
    parsedVariants.set(String(row.id), parsed.data);
    const visualAssetId = parsed.data.visual?.assetId ?? null;
    const soundAssetId = parsed.data.sound?.assetId ?? null;
    if (
      parsed.data.id !== row.id ||
      stored.kind !== row.kind ||
      (parsed.data.enabled ? 1 : 0) !== row.enabled ||
      parsed.data.weight !== row.weight ||
      visualAssetId !== row.visual_asset_id ||
      soundAssetId !== row.sound_asset_id
    ) {
      errors.push(`screen_effect_variants[${index}] does not match its document JSON.`);
    }
    const routeIds = (tables.screen_effect_audio_routes ?? [])
      .filter((route) => route.variant_id === row.id)
      .sort((left, right) => Number(left.position) - Number(right.position))
      .map((route) => String(route.route_id));
    if (!sameStrings(routeIds, parsed.data.outputs.deviceRouteIds)) {
      errors.push(`screen_effect_variants[${index}] audio routes do not match its document JSON.`);
    }
  }

  const parsedBindings = new Map<string, ReturnType<typeof effectBindingSchema.parse>>();
  for (const [index, row] of (tables.screen_effect_bindings ?? []).entries()) {
    const parsed = effectBindingSchema.safeParse(parseJsonValue(row.document_json));
    if (!parsed.success) {
      pushSchemaError(errors, `screen_effect_bindings[${index}].document_json`, parsed);
      continue;
    }
    parsedBindings.set(String(row.id), parsed.data);
    if (
      parsed.data.id !== row.id ||
      parsed.data.selector.match.kind !== row.kind ||
      effectBindingIdentity(parsed.data) !== row.canonical_identity
    ) {
      errors.push(`screen_effect_bindings[${index}] does not match its document JSON.`);
    }
  }

  for (const [index, row] of tables.screen_effects.entries()) {
    const variants = (tables.screen_effect_variants ?? [])
      .filter((variant) => variant.effect_id === row.id)
      .sort((left, right) => Number(left.position) - Number(right.position))
      .flatMap((variant) => {
        const parsed = parsedVariants.get(String(variant.id));
        return parsed === undefined ? [] : [parsed];
      });
    const bindings = (tables.screen_effect_bindings ?? [])
      .filter((binding) => binding.effect_id === row.id)
      .sort((left, right) => Number(left.position) - Number(right.position))
      .flatMap((binding) => {
        const parsed = parsedBindings.get(String(binding.id));
        return parsed === undefined ? [] : [parsed];
      });
    pushSchemaError(errors, `screen_effects[${index}]`, screenEffectDocumentSchema.safeParse({
      schemaVersion: row.schema_version,
      id: row.id,
      name: row.name,
      enabled: sqlBoolean(row.enabled),
      description: row.description,
      category: row.category,
      priority: row.priority,
      bindings,
      variants
    }));
    if (row.enabled !== 0) errors.push(`screen_effects[${index}] must be disabled in a portable backup.`);
  }

  const settings = tables.module_playback_settings ?? [];
  if (!sameStrings(settings.map((row) => String(row.module_id)).sort(), ["alerts", "screen-effects"])) {
    errors.push("module_playback_settings must contain exactly one Alerts and one Screen Effects row.");
  }
  for (const [index, row] of settings.entries()) {
    if (
      row.module_id !== "alerts" && row.module_id !== "screen-effects" ||
      row.paused !== 0 && row.paused !== 1 ||
      !Number.isInteger(row.cooldown_seconds) ||
      Number(row.cooldown_seconds) < 0 ||
      Number(row.cooldown_seconds) > 86_400
    ) {
      errors.push(`module_playback_settings[${index}] contains invalid module settings.`);
    }
  }
  return errors;
}

function splitStoredEffectVariant(value: unknown): { readonly kind: unknown; readonly variant: unknown } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { kind: undefined, variant: value };
  }
  const { kind, ...variant } = value as Record<string, unknown>;
  return { kind, variant };
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function normalizeModerationSettingsRow(row: BackupRow): ModerationSettings {
  return normalizeModerationSettings({
    renderedText: {
      maxLength: row.rendered_max_length as number,
      blockedTerms: parseJsonValue(row.rendered_blocked_terms_json) as readonly string[],
      stripUrls: row.rendered_strip_urls === 1
    },
    ttsText: {
      maxLength: row.tts_max_length as number,
      blockedTerms: parseJsonValue(row.tts_blocked_terms_json) as readonly string[],
      stripUrls: row.tts_strip_urls === 1
    }
  });
}

function validateUniqueConstraints(tables: BackupConfiguration["tables"]): readonly string[] {
  const errors: string[] = [];
  const constraints = [
    ["overlay_module_config", ["module_id"]],
    ["overlay_surfaces", ["id"]],
    ["alert_collections", ["id"]],
    ["alert_rules", ["id"]],
    ["asset_metadata", ["id"]],
    ["provider_registrations", ["id"]],
    ["alert_rule_collections", ["rule_id", "collection_id"]],
    ["alert_rule_conditions", ["rule_id", "position"]],
    ["alert_variants", ["id"]],
    ["alert_variants", ["rule_id", "variant_order"]],
    ["alert_set_metadata", ["set_id"]],
    ["alert_rule_management_metadata", ["rule_id"]],
    ["asset_library_metadata", ["asset_id"]],
    ["audio_output_routes", ["id"]],
    ["timer_definitions", ["id"]],
    ["timer_audio_routes", ["timer_id", "route_id"]],
    ["timer_audio_routes", ["timer_id", "position"]],
    ["screen_effects", ["id"]],
    ["screen_effect_variants", ["id"]],
    ["screen_effect_variants", ["effect_id", "position"]],
    ["screen_effect_bindings", ["id"]],
    ["screen_effect_bindings", ["effect_id", "position"]],
    ["screen_effect_bindings", ["effect_id", "canonical_identity"]],
    ["screen_effect_audio_routes", ["variant_id", "route_id"]],
    ["screen_effect_audio_routes", ["variant_id", "position"]],
    ["module_playback_settings", ["module_id"]],
    ["alert_editor_documents", ["alert_id"]]
  ] as const;
  for (const [tableName, columns] of constraints) {
    const seen = new Set<string>();
    for (const [index, row] of (tables[tableName] ?? []).entries()) {
      const key = JSON.stringify(columns.map((column) => row[column]));
      if (seen.has(key)) {
        errors.push(`${tableName}[${index}] duplicates the unique key (${columns.join(", ")}).`);
      }
      seen.add(key);
    }
  }

  const routeNames = new Set<string>();
  for (const [index, row] of (tables.audio_output_routes ?? []).entries()) {
    // SQLite NOCASE folds ASCII, not the current machine's locale or Unicode case.
    const name = String(row.name).replace(/[A-Z]/g, character => character.toLowerCase());
    if (routeNames.has(name)) errors.push(`audio_output_routes[${index}] duplicates another route name case-insensitively.`);
    routeNames.add(name);
  }
  const collectionNames = new Set<string>();
  let activeCollectionCount = 0;
  const alertCollections = tables.alert_collections ?? [];
  for (const [index, row] of alertCollections.entries()) {
    const normalizedName = typeof row.name === "string" ? row.name.trim().toLocaleLowerCase() : String(row.name);
    if (collectionNames.has(normalizedName)) {
      errors.push(`alert_collections[${index}] duplicates another set name case-insensitively.`);
    }
    collectionNames.add(normalizedName);
    if (row.enabled === 1) activeCollectionCount += 1;
  }
  if (alertCollections.length === 0) {
    errors.push("alert_collections must contain at least one alert set.");
  }
  if (activeCollectionCount === 0) {
    errors.push("alert_collections must contain exactly one active alert set.");
  } else if (activeCollectionCount > 1) {
    errors.push("alert_collections contains more than one active alert set.");
  }

  // Same rule as migration 036: event sources allow one active registration per kind, other capabilities one in total.
  const activeProviders = new Set<string>();
  for (const [index, row] of (tables.provider_registrations ?? []).entries()) {
    if (row.active !== 1) continue;
    const slot = row.capability === "event-source"
      ? `active event source of kind "${String(row.kind)}"`
      : `active provider for capability "${String(row.capability)}"`;
    if (activeProviders.has(slot)) errors.push(`provider_registrations[${index}] duplicates the ${slot}.`);
    activeProviders.add(slot);
  }
  return errors;
}

function parseJsonValue(value: unknown): unknown {
  if (typeof value !== "string") return undefined;
  try {
    return JSON.parse(value) as unknown;
  }
  // error-provenance: allow expected -- failure is intentionally converted to the bounded fallback at this boundary
  catch {
    return undefined;
  }
}

function sqlBoolean(value: unknown): boolean | unknown {
  if (value === 1) return true;
  if (value === 0) return false;
  return value;
}

function validateProviderConnections(tables: BackupConfiguration["tables"]): string[] {
  const errors: string[] = [];
  for (const row of tables.provider_registrations ?? []) {
    const configuration = parseJsonValue(row.non_secret_config_json);
    const parsed = providerSetupInputSchema.safeParse({ kind: row.kind, name: row.name, configuration });
    if (!parsed.success || (typeof row.non_secret_config_json === "string" && findForbiddenSecretField(row.non_secret_config_json) !== null)) {
      errors.push("Provider connection settings require replacement with credential-free local settings.");
    }
  }
  return errors;
}

function pushSchemaError(
  errors: string[],
  location: string,
  result: { readonly success: boolean; readonly error?: { readonly issues: readonly { readonly message: string }[] } }
): void {
  if (result.success) return;
  const detail = result.error?.issues[0]?.message ?? "value does not match the supported schema";
  errors.push(`${location} failed domain validation: ${detail}.`);
}

function validateReferences(tables: BackupConfiguration["tables"]): readonly string[] {
  const errors: string[] = [];
  const ids = (tableName: string, column: string) => new Set((tables[tableName] ?? []).map((row) => String(row[column])));
  const collectionIds = ids("alert_collections", "id");
  const ruleIds = ids("alert_rules", "id");
  const variantIds = ids("alert_variants", "id");
  const alertEditorDocumentIds = new Set([...ruleIds, ...variantIds]);
  const assetIds = ids("asset_metadata", "id");
  const assetMediaTypes = new Map((tables.asset_metadata ?? []).map(row => [String(row.id), String(row.media_type)]));
  for (const [index, row] of (tables.overlay_module_config ?? []).entries()) {
    if (row.module_id !== "music") continue;
    const parsed = musicModuleConfigSchema.safeParse(parseJsonValue(row.config_json));
    if (!parsed.success) continue;
    for (const reference of collectMusicAssetReferences(parsed.data)) {
      const actual = assetMediaTypes.get(reference.assetId);
      const expected = reference.usageRole === "branding" ? "image" : "font";
      if (actual !== expected) errors.push(`overlay_module_config[${index}] Music ${reference.ownerId}/${reference.variantId}/${reference.usageRole} references missing or incompatible asset_metadata "${reference.assetId}".`);
    }
  }
  const audioRouteIds = ids("audio_output_routes", "id");
  const effectIds = ids("screen_effects", "id");
  const effectVariantIds = ids("screen_effect_variants", "id");
  const timerIds = ids("timer_definitions", "id");
  checkReferences(errors, tables.alert_rule_collections, "rule_id", ruleIds, "alert_rules");
  checkReferences(errors, tables.alert_rule_collections, "collection_id", collectionIds, "alert_collections");
  checkReferences(errors, tables.alert_rule_conditions, "rule_id", ruleIds, "alert_rules");
  checkReferences(errors, tables.alert_variants, "rule_id", ruleIds, "alert_rules");
  checkReferences(errors, tables.alert_set_metadata, "set_id", collectionIds, "alert_collections");
  checkReferences(errors, tables.alert_rule_management_metadata, "rule_id", ruleIds, "alert_rules");
  checkReferences(errors, tables.asset_library_metadata, "asset_id", assetIds, "asset_metadata");
  checkReferences(errors, tables.alert_editor_documents, "alert_id", alertEditorDocumentIds, "alert_rules or alert_variants");
  checkReferences(errors, tables.screen_effect_variants, "effect_id", effectIds, "screen_effects");
  checkReferences(errors, tables.screen_effect_bindings, "effect_id", effectIds, "screen_effects");
  checkReferences(errors, tables.screen_effect_audio_routes, "variant_id", effectVariantIds, "screen_effect_variants");
  checkReferences(errors, tables.screen_effect_audio_routes, "route_id", audioRouteIds, "audio_output_routes");
  checkReferences(errors, tables.timer_audio_routes, "timer_id", timerIds, "timer_definitions");
  checkReferences(errors, tables.timer_audio_routes, "route_id", audioRouteIds, "audio_output_routes");
  for (const [index, row] of (tables.alert_variants ?? []).entries()) {
    for (const column of ["visual_asset_id", "audio_asset_id"] as const) {
      const value = row[column];
      if (value !== null && value !== undefined && !assetIds.has(String(value))) {
        errors.push(`alert_variants[${index}].${column} references missing asset_metadata "${String(value)}".`);
      }
    }
  }
  for (const [index, row] of (tables.screen_effect_variants ?? []).entries()) {
    for (const column of ["visual_asset_id", "sound_asset_id"] as const) {
      const value = row[column];
      if (value !== null && value !== undefined && !assetIds.has(String(value))) {
        errors.push(`screen_effect_variants[${index}].${column} references missing asset_metadata "${String(value)}".`);
      }
    }
  }
  for (const [index, row] of (tables.timer_definitions ?? []).entries()) {
    for (const column of ["icon_asset_id", "start_audio_asset_id", "end_audio_asset_id"] as const) {
      const value = row[column];
      if (value !== null && value !== undefined && !assetIds.has(String(value))) {
        errors.push(`timer_definitions[${index}].${column} references missing asset_metadata "${String(value)}".`);
      } else if (value !== null && value !== undefined && !isTimerAssetCompatible(
        column === "icon_asset_id" ? "icon" : column === "start_audio_asset_id" ? "start-audio" : "end-audio",
        assetMediaTypes.get(String(value)) ?? ""
      )) {
        errors.push(`timer_definitions[${index}].${column} references incompatible asset_metadata "${String(value)}".`);
      }
    }
  }
  return errors;
}

function checkReferences(
  errors: string[],
  rows: readonly BackupRow[] | undefined,
  column: string,
  targets: ReadonlySet<string>,
  targetTable: string
): void {
  for (const [index, row] of (rows ?? []).entries()) {
    const value = String(row[column]);
    if (!targets.has(value)) errors.push(`${targetTable} does not contain ${column} "${value}" referenced by row ${index}.`);
  }
}
