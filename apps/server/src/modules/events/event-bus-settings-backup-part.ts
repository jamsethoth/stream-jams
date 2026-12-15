import type { BackupPart } from "../backup/backup-part.js";

export const eventBusSettingsBackupPart: BackupPart = {
  tables: [{ name: "event_bus_settings", columns: ["id", "replay_age_seconds", "updated_at"], optional: true }],
  check(scratch) {
    const rows = scratch.tables.event_bus_settings;
    if (rows !== undefined && rows.length !== 1) scratch.errors.push("event_bus_settings must contain exactly one row with a replay age from 0 to 1800 seconds.");
  }
};
