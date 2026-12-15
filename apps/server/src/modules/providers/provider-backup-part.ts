import { providerSetupInputSchema } from "@stream-jams/core";
import type { BackupPart, BackupRow } from "../backup/backup-part.js";
import { findForbiddenSecretField } from "../backup/forbidden-secret-field.js";
import { mapProviderRegistrationRow } from "./sqlite-provider-registration-repository.js";

/** False when the saved connection settings hold a credential or can't be set up again. */
export function isPortableProvider(row: BackupRow): boolean {
  try {
    const json = String(row.non_secret_config_json);
    return findForbiddenSecretField(json) === null
      && providerSetupInputSchema.safeParse({ kind: row.kind, name: row.name, configuration: JSON.parse(json) }).success;
  }
  // error-provenance: allow expected -- unreadable settings are not portable; the caller reports a fixed text
  catch { return false; }
}

export const providerBackupPart: BackupPart = {
  tables: [{
    name: "provider_registrations",
    columns: ["id", "name", "kind", "capability", "non_secret_config_json", "active", "connection_state", "intake_state", "validated_at", "error_json", "available_voices_json", "tts_safety_json", "created_at", "updated_at"],
    json: ["non_secret_config_json", "error_json", "available_voices_json", "tts_safety_json"],
    orderBy: ["capability", "name", "id"],
    exported: {
      connection_state: "'disconnected'",
      intake_state: "CASE WHEN capability = 'event-source' THEN 'inactive' END",
      validated_at: "NULL",
      error_json: "NULL",
      available_voices_json: "'[]'"
    },
    localColumns: { secret_ref_json: null },
    duplicate: {
      capability: row => `duplicates the active provider for capability "${String(row.capability)}"`,
      kind: row => `duplicates the active event source of kind "${String(row.kind)}"`
    }
  }],
  check(scratch) {
    for (const [index, row] of (scratch.tables.provider_registrations ?? []).entries()) {
      if (findForbiddenSecretField(String(row.non_secret_config_json)) !== null) scratch.errors.push(`provider_registrations[${index}].non_secret_config_json contains a forbidden secret field.`);
      // Fixed text: the configuration may hold a credential, so nothing from it may appear.
      if (!isPortableProvider(row)) scratch.errors.push("Provider connection settings require replacement with credential-free local settings.");
    }
    for (const { at, row } of scratch.rows("provider_registrations")) {
      scratch.attempt(at, () => mapProviderRegistrationRow(scratch.stored("provider_registrations", "id", row.id)));
    }
  }
};
