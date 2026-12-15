import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import {
  isOrdinaryOverlayOutput,
  eventBusReplayAgeDefaultSeconds,
  parseStoredAlertEditorDocument,
  surfaceConfigurationSchema,
  normalizeModerationSettings,
  overlayPurposeSchema,
  providerKindSchema,
  targetProfileIdSchema,
  type ConfigurationBackupArchive,
  type ConfigurationBackupOutput,
  type ModerationSettings
} from "@stream-jams/core";
import { runInTransaction } from "../db/database.js";
import { isPortableProvider } from "../providers/provider-backup-part.js";
import type { BackupRow } from "./backup-part.js";
import { backupParts } from "./backup-parts.js";
import { validateBackupTables } from "./backup-scratch.js";
import type { ConfigurationSnapshotRepository } from "./configuration-backup-service.js";

type BackupConfiguration = ConfigurationBackupArchive["configuration"];
const backupTables = backupParts.flatMap((part) => part.tables);
/** Local state that restore clears and a restore point keeps. */
const localTables = ["overlay_keys", "twitch_accounts", "timer_automation_credential", "automation_grants"] as const;
const restorePointMarker = Symbol("configuration-restore-point");

interface SqliteConfigurationRestorePoint {
  readonly marker: typeof restorePointMarker;
  readonly tables: Readonly<Record<string, readonly BackupRow[]>>;
}

export class SqliteConfigurationSnapshotRepository implements ConfigurationSnapshotRepository {
  constructor(private readonly connection: DatabaseSync) {}

  snapshot(): Omit<BackupConfiguration, "appConfig"> {
    const tables: BackupConfiguration["tables"] = {};
    for (const definition of backupTables) {
      const columns = definition.columns.map((column) => definition.exported?.[column] === undefined ? column : `${definition.exported[column]} AS ${column}`);
      const rows = this.connection.prepare(`SELECT ${columns.join(", ")} FROM ${definition.name} ORDER BY ${(definition.orderBy ?? definition.columns.slice(0, 1)).join(", ")}`).all();
      tables[definition.name] = rows.filter(row => definition.name !== "overlay_surfaces" || (row as Record<string, unknown>).kind !== "unified-browser").map(row => {
        const record = toPlainRecord(row);
        if (definition.name === "overlay_surfaces") return portableSurfaceRow(record);
        if (definition.name === "screen_effects") return { ...record, enabled: 0 };
        return record;
      });
    }

    if (!(tables.provider_registrations ?? []).every(isPortableProvider)) {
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
        [...backupTables.map((definition) => definition.name), ...localTables].map((name) => [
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
      this.#clear();
      for (const name of [...backupTables.map((definition) => definition.name), ...localTables]) {
        insertCapturedRows(this.connection, name, restorePoint.tables[name] ?? []);
      }
    });
  }

  validate(configuration: BackupConfiguration): readonly string[] {
    const errors = [...validateBackupTables(backupParts, configuration.tables)];
    for (const [index, output] of configuration.overlayOutputs.entries()) {
      if (!isOrdinaryOverlayOutput(output)) errors.push(`overlayOutputs[${index}] is not an ordinary module/profile source.`);
      if (output.scope !== "unified" && output.scope !== "module") errors.push(`overlayOutputs[${index}].scope is invalid.`);
      if (output.scope === "module" && output.moduleId === null) errors.push(`overlayOutputs[${index}].moduleId is required for module scope.`);
      if (output.scope === "unified" && (output.moduleId !== null || output.targetProfileId !== null)) errors.push(`overlayOutputs[${index}] contains module-only fields for unified scope.`);
    }
    return errors;
  }

  replace(input: { readonly tables: BackupConfiguration["tables"]; readonly assets: readonly import("@stream-jams/core").AssetRecord[] }): void {
    const errors = validateBackupTables(backupParts, input.tables);
    if (errors.length > 0) throw new TypeError(`Invalid backup configuration: ${errors.join(" ")}`);

    runInTransaction(this.connection, () => {
      const currentDataRevision = Number((this.connection.prepare("SELECT revision FROM data_overlay_meta WHERE id = 1").get() as { revision?: unknown } | undefined)?.revision ?? 0);
      this.#clear();
      for (const definition of backupTables) {
        if (definition.name === "data_overlay_meta") {
          // Open Data and Operator pages drop lower revisions, so a restore always moves the revision forward.
          const archivedRevision = Number(input.tables.data_overlay_meta?.[0]?.revision ?? 0);
          insertCapturedRows(this.connection, definition.name, [{ id: 1, revision: Math.max(currentDataRevision, archivedRevision) + 1 }]);
          continue;
        }
        if (definition.name === "screen_effect_sets" && input.tables.screen_effect_sets === undefined) {
          insertCapturedRows(this.connection, definition.name, [{ id: "screen-effects-default", name: "Default", active: 1 }]);
          this.connection.prepare("INSERT INTO screen_effect_set_memberships (effect_id, set_id) SELECT id, 'screen-effects-default' FROM screen_effects").run();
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
        const statement = this.connection.prepare(`INSERT INTO ${definition.name} (${definition.columns.join(", ")}) VALUES (${placeholders})`);
        for (const row of input.tables[definition.name] ?? []) {
          statement.run(...definition.columns.map((column) => {
            if (definition.name === "alert_editor_documents" && column === "document_json") {
              return JSON.stringify(parseStoredAlertEditorDocument(JSON.parse(String(row[column]))));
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

  #clear(): void {
    for (const name of [...localTables, ...backupTables.map((definition) => definition.name).reverse()]) this.connection.prepare(`DELETE FROM ${name}`).run();
  }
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
    connection.prepare(`INSERT INTO ${tableName} (${columns.join(", ")}) VALUES (${placeholders})`)
      .run(...columns.map((column) => row[column] as SQLInputValue));
  }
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

function normalizeModerationSettingsRow(row: BackupRow): ModerationSettings {
  return normalizeModerationSettings({
    renderedText: {
      maxLength: row.rendered_max_length as number,
      blockedTerms: JSON.parse(String(row.rendered_blocked_terms_json)) as readonly string[],
      stripUrls: row.rendered_strip_urls === 1
    },
    ttsText: {
      maxLength: row.tts_max_length as number,
      blockedTerms: JSON.parse(String(row.tts_blocked_terms_json)) as readonly string[],
      stripUrls: row.tts_strip_urls === 1
    }
  });
}
