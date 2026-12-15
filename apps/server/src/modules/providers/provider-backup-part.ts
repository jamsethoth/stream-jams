import { providerSetupInputSchema } from "@stream-jams/core";
import type { BackupPart } from "../backup/backup-part.js";
import { findForbiddenSecretField } from "../backup/forbidden-secret-field.js";
import { mapProviderRegistrationRow } from "./sqlite-provider-registration-repository.js";

export const providerBackupPart: BackupPart = {
  tables: [{
    name: "provider_registrations",
    columns: ["id", "name", "kind", "capability", "non_secret_config_json", "active", "connection_state", "intake_state", "validated_at", "error_json", "available_voices_json", "tts_safety_json", "created_at", "updated_at"],
    json: ["non_secret_config_json", "error_json", "available_voices_json", "tts_safety_json"],
    localColumns: { secret_ref_json: null },
    duplicate: {
      capability: row => `duplicates the active provider for capability "${String(row.capability)}"`,
      kind: row => `duplicates the active event source of kind "${String(row.kind)}"`
    }
  }],
  check(scratch) {
    for (const [index, row] of (scratch.tables.provider_registrations ?? []).entries()) {
      if (findForbiddenSecretField(String(row.non_secret_config_json)) !== null) scratch.errors.push(`provider_registrations[${index}].non_secret_config_json contains a forbidden secret field.`);
    }
    for (const { at, row } of scratch.rows("provider_registrations")) {
      const record = scratch.attempt(at, () => mapProviderRegistrationRow(scratch.stored("provider_registrations", "id", row.id)));
      if (record !== null && !providerSetupInputSchema.safeParse({ kind: record.provider.kind, name: record.provider.name, configuration: record.configuration }).success) {
        // Fixed text: the configuration may hold a credential, so nothing from it may appear.
        scratch.errors.push("Provider connection settings require replacement with credential-free local settings.");
      }
    }
  }
};
