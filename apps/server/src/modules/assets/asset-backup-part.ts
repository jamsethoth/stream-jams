import { assetMetadataUpdateInputSchema } from "@stream-jams/core";
import type { BackupPart } from "../backup/backup-part.js";
import { mapMetadata } from "./sqlite-asset-library-metadata-repository.js";
import { mapAssetRecordRow } from "./sqlite-asset-repository.js";

export const assetBackupPart: BackupPart = {
  tables: [
    {
      name: "asset_metadata",
      columns: ["id", "original_file_name", "media_type", "mime_type", "size_bytes", "checksum", "duration_ms"],
      optionalColumns: ["duration_ms"],
      localColumns: { storage_path: row => `backup/${String(row.id)}` }
    },
    { name: "asset_library_metadata", columns: ["asset_id", "display_name", "tags_json", "created_at", "updated_at"], json: ["tags_json"] }
  ],
  check(scratch) {
    for (const { at, row } of scratch.rows("asset_metadata")) scratch.attempt(at, () => mapAssetRecordRow(scratch.stored("asset_metadata", "id", row.id)));
    for (const { at, row } of scratch.rows("asset_library_metadata")) {
      scratch.attempt(at, () => assetMetadataUpdateInputSchema.parse(mapMetadata(scratch.stored("asset_library_metadata", "asset_id", row.asset_id))));
    }
  }
};
