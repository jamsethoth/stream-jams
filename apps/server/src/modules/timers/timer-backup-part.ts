import type { BackupPart } from "../backup/backup-part.js";
import { SqliteTimerDefinitionRepository } from "./sqlite-timer-definition-repository.js";
import { isTimerAssetCompatible } from "./timer-asset-role.js";

export const timerBackupPart: BackupPart = {
  tables: [
    {
      name: "timer_definitions",
      columns: ["id", "label", "duration_ms", "icon_asset_id", "start_audio_asset_id", "end_audio_asset_id", "browser_source", "created_at", "updated_at", "event_rules_json"],
      json: ["event_rules_json"]
    },
    { name: "timer_audio_routes", columns: ["timer_id", "route_id", "position"], orderBy: ["timer_id", "position", "route_id"] }
  ],
  check(scratch) {
    const timers = new SqliteTimerDefinitionRepository(scratch.database.connection);
    for (const { at, row } of scratch.rows("timer_definitions")) scratch.attempt(at, () => timers.findById(String(row.id)));
    const mediaTypes = new Map((scratch.tables.asset_metadata ?? []).map(row => [row.id, row.media_type]));
    for (const [index, row] of (scratch.tables.timer_definitions ?? []).entries()) {
      for (const [column, role] of [["icon_asset_id", "icon"], ["start_audio_asset_id", "start-audio"], ["end_audio_asset_id", "end-audio"]] as const) {
        const mediaType = mediaTypes.get(row[column]);
        if (mediaType !== undefined && !isTimerAssetCompatible(role, String(mediaType))) scratch.errors.push(`timer_definitions[${index}].${column} references incompatible asset_metadata "${String(row[column])}".`);
      }
    }
  }
};
