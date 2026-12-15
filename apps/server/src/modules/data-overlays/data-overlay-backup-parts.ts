import type { BackupPart } from "../backup/backup-part.js";
import { SqliteDataOverlayRepository } from "./sqlite-data-overlay-repository.js";
import { SqliteDataTemplateRepository } from "./sqlite-data-template-repository.js";

/** Columns that a save derives from the documents. */
const derivedColumns = {
  data_reset_groups: "SELECT id, name_key FROM data_reset_groups ORDER BY id",
  data_values: "SELECT id, name_key, reset_group_id FROM data_values ORDER BY id",
  data_goals: "SELECT id, name_key, value_id FROM data_goals ORDER BY id",
  data_canvases: "SELECT id, name_key FROM data_canvases ORDER BY id",
  data_pins: "SELECT value_id, position FROM data_pins ORDER BY position",
  data_element_refs: "SELECT * FROM data_element_refs ORDER BY canvas_id, element_id"
} as const;

export const dataOverlayBackupPart: BackupPart = {
  together: () => "Data Overlays backup tables are incomplete.",
  tables: [
    { name: "data_overlay_meta", columns: ["id", "revision"], optional: true },
    { name: "data_reset_groups", columns: ["id", "name_key", "document"], json: ["document"], optional: true },
    { name: "data_values", columns: ["id", "name_key", "reset_group_id", "document"], json: ["document"], optional: true },
    { name: "data_goals", columns: ["id", "name_key", "value_id", "document"], json: ["document"], optional: true },
    { name: "data_canvases", columns: ["id", "name_key", "document"], json: ["document"], optional: true },
    { name: "data_pins", columns: ["value_id", "position"], orderBy: ["position"], optional: true },
    { name: "data_element_refs", columns: ["canvas_id", "element_id", "value_id", "goal_id", "asset_id"], orderBy: ["canvas_id", "element_id"], optional: true }
  ],
  check(scratch) {
    const meta = scratch.tables.data_overlay_meta;
    if (meta === undefined) return;
    if (meta.length !== 1) scratch.errors.push("Data Overlays metadata must contain exactly singleton ID 1.");
    if (scratch.rows("data_overlay_meta").length !== 1) return;
    const repository = new SqliteDataOverlayRepository(scratch.database);
    const state = scratch.attempt("Data Overlays saved state", () => repository.read());
    if (state === null) return;

    // Saving the state again must not change any derived column.
    const read = () => Object.entries(derivedColumns).map(([table, sql]) => [table, JSON.stringify(scratch.database.connection.prepare(sql).all())] as const);
    const before = new Map(read());
    scratch.attempt("Data Overlays saved state", () => repository.mutate(() => undefined));
    for (const [table, after] of read()) if (before.get(table) !== after) scratch.errors.push(`${table} rows do not match the saved Data Overlays documents.`);

    const mediaTypes = new Map((scratch.tables.asset_metadata ?? []).map(row => [row.id, row.media_type]));
    for (const canvas of state.canvases) for (const element of canvas.elements) {
      if (element.kind === "image" && mediaTypes.get(element.assetId) !== "image") scratch.errors.push(`Data Overlays canvas "${canvas.name}" uses asset "${element.assetId}", which is missing or is not a still image.`);
    }
  }
};

export const dataTemplateBackupPart: BackupPart = {
  tables: [{ name: "data_templates", columns: ["id", "name_key", "document"], json: ["document"], optional: true }],
  check(scratch) {
    scratch.attempt("Data templates", () => new SqliteDataTemplateRepository(scratch.database).read());
  }
};
