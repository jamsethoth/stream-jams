import { collectMusicAssetReferences, currentVideosModuleConfigSchema, musicModuleConfigSchema, overlayModuleConfigSchema, timersOverlayModuleConfigSchema } from "@stream-jams/core";
import { validateMusicCss } from "@stream-jams/core/music-style-policy";
import type { BackupPart } from "../backup/backup-part.js";
import { mapOverlayModuleConfigRow } from "./sqlite-module-config-repository.js";

export const moduleConfigBackupPart: BackupPart = {
  tables: [{ name: "overlay_module_config", columns: ["module_id", "enabled", "config_json", "updated_at"], json: ["config_json"] }],
  check(scratch) {
    const mediaTypes = new Map((scratch.tables.asset_metadata ?? []).map(row => [row.id, row.media_type]));
    for (const { at, row } of scratch.rows("overlay_module_config")) {
      const record = scratch.attempt(at, () => overlayModuleConfigSchema.parse(mapOverlayModuleConfigRow(scratch.stored("overlay_module_config", "module_id", row.module_id))));
      if (record?.moduleId === "timers") scratch.attempt(`${at}.config_json Timer appearance`, () => timersOverlayModuleConfigSchema.parse(record.config));
      if (record?.moduleId === "videos") scratch.attempt(`${at}.config_json Videos layout`, () => currentVideosModuleConfigSchema.parse(record.config));
      if (record?.moduleId !== "music") continue;
      const music = scratch.attempt(`${at}.config_json Music configuration`, () => musicModuleConfigSchema.parse(record.config));
      if (music === null) continue;
      const css = validateMusicCss(music.css.source, music.css.styleContractVersion);
      if (!css.valid) scratch.errors.push(`${at}.config_json contains invalid Music CSS: ${css.errors[0]?.message ?? "invalid stylesheet"}.`);
      for (const reference of collectMusicAssetReferences(music)) {
        if (mediaTypes.get(reference.assetId) !== (reference.usageRole === "branding" ? "image" : "font")) {
          scratch.errors.push(`${at} Music ${reference.ownerId}/${reference.variantId}/${reference.usageRole} references missing or incompatible asset_metadata "${reference.assetId}".`);
        }
      }
    }
  }
};
