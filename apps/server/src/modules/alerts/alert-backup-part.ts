import { alertRuleExternalIdentityIssue, parseStoredAlertEditorDocument } from "@stream-jams/core";
import type { BackupPart } from "../backup/backup-part.js";
import { SqliteAlertRepository } from "./sqlite-alert-repository.js";
import { mapRuleMetadata } from "./sqlite-alert-set-metadata-repository.js";

export const alertBackupPart: BackupPart = {
  tables: [
    {
      name: "alert_collections",
      columns: ["id", "name", "enabled"],
      duplicate: { name: () => "duplicates another set name case-insensitively", enabled: () => "makes more than one active alert set" }
    },
    { name: "alert_rules", columns: ["id", "name", "event_type", "enabled", "cooldown_seconds", "priority", "external_identity_json"], json: ["external_identity_json"] },
    { name: "alert_rule_collections", columns: ["rule_id", "collection_id"], orderBy: ["rule_id", "collection_id"] },
    { name: "alert_rule_conditions", columns: ["rule_id", "position", "field", "operator", "value_json"], orderBy: ["rule_id", "position"], json: ["value_json"] },
    {
      name: "alert_variants",
      columns: ["id", "rule_id", "name", "enabled", "weight", "visual_asset_id", "audio_asset_id", "text_template", "tts_config_json", "duration_ms", "layout_json", "conditions_json", "priority", "variant_order"],
      orderBy: ["rule_id", "variant_order", "id"],
      json: ["tts_config_json", "layout_json", "conditions_json"]
    },
    {
      name: "alert_set_metadata",
      columns: ["set_id", "starter", "starter_review_state"],
      ignoredColumns: ["landscape_enabled", "landscape_review_state", "vertical_enabled", "vertical_review_state"]
    },
    { name: "alert_rule_management_metadata", columns: ["rule_id", "provider_kind", "review_state", "target_profile_ids_json"], json: ["target_profile_ids_json"] },
    // After the alerts: an insert trigger refuses a document whose alert does not exist.
    { name: "alert_editor_documents", columns: ["alert_id", "document_json", "updated_at"], json: ["document_json"] }
  ],
  check(scratch) {
    const alerts = new SqliteAlertRepository(scratch.database.connection);
    const sets = scratch.tables.alert_collections ?? [];
    if (sets.length === 0) scratch.errors.push("alert_collections must contain at least one alert set.");
    if (!sets.some(row => row.enabled === 1)) scratch.errors.push("alert_collections must contain exactly one active alert set.");
    // The schema ignores case for ASCII only. The alert set service also refuses names like "ÉTÉ" and "été".
    const names = new Set<string>();
    for (const { at, row } of scratch.rows("alert_collections")) {
      const name = String(row.name).trim().toLocaleLowerCase();
      if (names.has(name)) scratch.errors.push(`${at} duplicates another set name case-insensitively.`);
      names.add(name);
      scratch.attempt(at, () => alerts.findCollectionByIdSync(String(row.id)));
    }

    // No schema rule covers variant order, and restore must keep it.
    const orders = new Set<string>();
    for (const [index, row] of (scratch.tables.alert_variants ?? []).entries()) {
      if (Number(row.variant_order) < 0) scratch.errors.push(`alert_variants[${index}].variant_order must be a non-negative integer.`);
      const key = JSON.stringify([row.rule_id, row.variant_order]);
      if (orders.has(key)) scratch.errors.push(`alert_variants[${index}] duplicates the unique key (rule_id, variant_order).`);
      orders.add(key);
    }
    for (const { at, row } of scratch.rows("alert_variants")) {
      // The repository reads conditions that are not a list as no conditions.
      if (!Array.isArray(JSON.parse(String(row.conditions_json)))) scratch.errors.push(`${at}.conditions_json must be a list of conditions.`);
    }
    for (const { at, row } of scratch.rows("alert_rules")) {
      const rule = scratch.attempt(at, () => alerts.findRuleByIdSync(String(row.id)));
      const issue = rule === null ? null : alertRuleExternalIdentityIssue(rule);
      if (issue !== null) scratch.errors.push(`${at}: ${issue}.`);
    }
    for (const { at, row } of scratch.rows("alert_rule_management_metadata")) {
      scratch.attempt(at, () => mapRuleMetadata(scratch.stored("alert_rule_management_metadata", "rule_id", row.rule_id)));
    }

    const routes = new Set((scratch.tables.audio_output_routes ?? []).map(row => row.id));
    for (const { at, row } of scratch.rows("alert_editor_documents")) {
      const document = scratch.attempt(at, () => parseStoredAlertEditorDocument(JSON.parse(String(row.document_json))));
      if (document === null) continue;
      if (document.id !== row.alert_id) scratch.errors.push(`${at}.alert_id does not match document_json.id.`);
      for (const id of document.outputs.deviceRouteIds) if (!routes.has(id)) scratch.errors.push(`${at} references a missing audio route "${id}".`);
    }
  }
};
