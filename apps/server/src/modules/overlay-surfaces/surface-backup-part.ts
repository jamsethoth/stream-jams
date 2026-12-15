import { surfaceConfigurationSchema } from "@stream-jams/core";
import type { BackupPart } from "../backup/backup-part.js";

export const surfaceBackupPart: BackupPart = {
  tables: [{ name: "overlay_surfaces", columns: ["id", "kind", "configuration_json", "updated_at"], json: ["configuration_json"], optional: true }],
  check(scratch) {
    // Not read through the repository: its list() creates the desktop surface when it is missing.
    for (const { at, row } of scratch.rows("overlay_surfaces")) {
      const surface = scratch.attempt(at, () => surfaceConfigurationSchema.parse(JSON.parse(String(row.configuration_json))));
      if (surface === null) continue;
      if (surface.id !== row.id || surface.kind !== row.kind) scratch.errors.push(`${at} does not match its configuration_json.`);
      if (surface.kind !== "desktop") scratch.errors.push(`${at} is a retired public surface.`);
      else if (surface.enabled || surface.displayId !== null || surface.displayLabel !== null || surface.autoFollowDisplayName) {
        scratch.errors.push(`${at} must be disabled and unbound in a portable backup.`);
      }
    }
  }
};
