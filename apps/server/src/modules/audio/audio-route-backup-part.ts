import type { BackupPart } from "../backup/backup-part.js";
import { SqliteAudioOutputRouteRepository } from "./sqlite-audio-output-route-repository.js";

export const audioRouteBackupPart: BackupPart = {
  tables: [{
    name: "audio_output_routes",
    columns: ["id", "name", "device_id", "device_label", "auto_follow_device_name"],
    exported: { device_id: "NULL", device_label: "NULL", auto_follow_device_name: "0" },
    duplicate: { name: () => "duplicates another route name case-insensitively" }
  }],
  check(scratch) {
    const routes = new SqliteAudioOutputRouteRepository(scratch.database.connection);
    for (const { at, row } of scratch.rows("audio_output_routes")) {
      scratch.attempt(at, () => routes.findById(String(row.id)));
      if ((row.device_id ?? null) !== null || (row.device_label ?? null) !== null || row.auto_follow_device_name !== 0) scratch.errors.push(`${at} must be unbound in a portable backup.`);
    }
  }
};
