import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DataOverlayService, DefaultMediaImportPipeline, type AssetRecord } from "@stream-jams/core";
import { describe, expect, it } from "vitest";
import { createInMemoryStreamJamsDatabase, openStreamJamsDatabase } from "../db/database.js";
import { SqliteDataOverlayRepository } from "../data-overlays/sqlite-data-overlay-repository.js";
import { SqliteAssetRepository } from "./sqlite-asset-repository.js";

describe("SqliteAssetRepository", () => {
  it("refuses to turn an image into other media when a canvas starts using it during the replacement", async () => {
    using database = createInMemoryStreamJamsDatabase();
    const repository = new SqliteAssetRepository(database.connection);
    const image: AssetRecord = { id: "image", originalFileName: "a.png", mediaType: "image", mimeType: "image/png", sizeBytes: 1, checksum: "sha256:a", storagePath: "image/a.png", durationMs: null };
    await repository.save(image);
    const canvases = new DataOverlayService(new SqliteDataOverlayRepository(database), { generateId: () => "canvas", now: () => "2026-12-15T00:00:00.000Z", resolveImageAsset: () => true });
    const pipeline = new DefaultMediaImportPipeline({
      repository, generateId: () => "unused", calculateChecksum: () => "sha256:b",
      validator: { validate: () => ({ accepted: true, reason: null, mediaType: "audio", normalizedExtension: ".mp3" }) },
      probe: { inspect: async () => {
        // The route has already found no usages; another request now saves a canvas that uses the image.
        canvases.createCanvas({ name: "Goals", enabled: true, order: 0, targetProfileId: "landscape", outputs: { browser: true, desktop: false }, elements: [
          { id: "element", kind: "image", order: 0, x: 0, y: 0, width: 10, height: 10, visible: true, stalePolicy: "retain-last", assetId: "image", fit: "contain" }] });
        return { durationMs: 5 };
      } },
      store: { write: async () => ({ storagePath: "audio/b.mp3" }) }
    });

    await expect(pipeline.importMedia({ assetId: "image", originalFileName: "b.mp3", mimeType: "audio/mpeg", bytes: new Uint8Array([1]) })).rejects.toThrow("Data Overlays canvas");
    expect(await repository.findById("image")).toEqual(image);
    await expect(repository.save({ ...image, checksum: "sha256:c" })).resolves.toMatchObject({ checksum: "sha256:c" });

    // A record that was already wrong can still be saved, for example to fill in its duration.
    database.connection.prepare("UPDATE asset_metadata SET media_type = 'audio', mime_type = 'audio/mpeg' WHERE id = 'image'").run();
    const affected = (await repository.findById("image"))!;
    await expect(repository.save({ ...affected, durationMs: 7 })).resolves.toMatchObject({ durationMs: 7 });
  });

  it("saves, updates, finds, lists, and deletes asset metadata records", async () => {
    using database = createInMemoryStreamJamsDatabase();
    const repository = new SqliteAssetRepository(database.connection);
    const asset: AssetRecord = {
      id: "asset-image-1",
      originalFileName: "alert.png",
      mediaType: "image",
      mimeType: "image/png",
      sizeBytes: 1024,
      checksum: "sha256:abc",
      storagePath: "assets/asset-image-1.png",
      durationMs: null
    };
    const updatedAsset: AssetRecord = {
      ...asset,
      originalFileName: "alert-updated.png",
      sizeBytes: 2048,
      checksum: "sha256:def",
      durationMs: 2048
    };

    await expect(repository.findById("asset-image-1")).resolves.toBeNull();

    await repository.save(asset);
    await expect(repository.findById("asset-image-1")).resolves.toEqual(asset);
    await expect(repository.findManyByIds([])).resolves.toEqual(new Map());
    await expect(repository.findManyByIds([asset.id, asset.id, "missing"])).resolves.toEqual(
      new Map([[asset.id, asset]])
    );
    await expect(repository.list()).resolves.toEqual([asset]);

    await repository.save(updatedAsset);
    await expect(repository.findById("asset-image-1")).resolves.toEqual(updatedAsset);

    database.connection.prepare(
      "INSERT INTO asset_library_metadata (asset_id, display_name, tags_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
    ).run(asset.id, "Alert", "[]", "2026-07-20T00:00:00.000Z", "2026-07-20T00:00:00.000Z");

    await repository.delete("asset-image-1");
    await expect(repository.findById("asset-image-1")).resolves.toBeNull();
    expect(database.connection.prepare("SELECT asset_id FROM asset_library_metadata").all()).toEqual([]);
  });
});

it("retains font metadata across database restart", async () => {
  const directory = mkdtempSync(join(tmpdir(), "stream-jams-font-"));
  const path = join(directory, "font.sqlite");
  const record: AssetRecord = { id: "font", originalFileName: "font.woff2", mediaType: "font", mimeType: "font/woff2", sizeBytes: 100, checksum: "a".repeat(64), storagePath: "font/font.woff2", durationMs: null };
  try {
    const first = openStreamJamsDatabase(path);
    await new SqliteAssetRepository(first.connection).save(record); first.close();
    const second = openStreamJamsDatabase(path);
    try { await expect(new SqliteAssetRepository(second.connection).findById("font")).resolves.toEqual(record); } finally { second.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
