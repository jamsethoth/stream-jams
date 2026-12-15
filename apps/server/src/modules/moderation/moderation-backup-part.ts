import type { BackupPart } from "../backup/backup-part.js";
import { SqliteModerationSettingsRepository } from "./sqlite-moderation-settings-repository.js";

export const moderationBackupPart: BackupPart = {
  tables: [{
    name: "alert_moderation_settings",
    columns: ["id", "rendered_max_length", "rendered_blocked_terms_json", "rendered_strip_urls", "tts_max_length", "tts_blocked_terms_json", "tts_strip_urls"],
    json: ["rendered_blocked_terms_json", "tts_blocked_terms_json"],
    localColumns: { updated_at: () => "scratch" }
  }],
  check(scratch) {
    if ((scratch.tables.alert_moderation_settings ?? []).length !== 1) scratch.errors.push("alert_moderation_settings must contain exactly one row.");
    for (const { at } of scratch.rows("alert_moderation_settings")) scratch.attempt(at, () => new SqliteModerationSettingsRepository(scratch.database.connection).read());
  }
};
