import {
  compatibilityAlertTextBoxStyle,
  compatibilityAlertTextStyle,
  createScreenEffectDocument,
  DataOverlayService,
  bundledDataTemplates,
  dataOverlayBackupTables,
  type ConfigurationBackupArchive
} from "@stream-jams/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createInMemoryStreamJamsDatabase, type StreamJamsDatabase } from "../db/database.js";
import { SqliteEffectRepository } from "../screen-effects/sqlite-effect-repository.js";
import { SqliteEffectSetRepository } from "../screen-effects/sqlite-effect-set-repository.js";
import { backupParts } from "./backup-parts.js";
import { validateBackupTables } from "./backup-scratch.js";
import { SqliteConfigurationSnapshotRepository } from "./sqlite-configuration-snapshot-repository.js";
import { SqliteDataOverlayRepository } from "../data-overlays/sqlite-data-overlay-repository.js";

function seedData(database: StreamJamsDatabase): SqliteDataOverlayRepository {
  const repository = new SqliteDataOverlayRepository(database);
  let id = 0;
  const service = new DataOverlayService(repository, { generateId: () => `data-${++id}`, now: () => "2026-10-08T00:00:00.000Z", resolveImageAsset: assetId => assetId === "asset-follow" });
  const group = service.createResetGroup({ name: "Session" }).resetGroups[0]!;
  const value = service.createValue({ name: "Score", kind: "integer", resetDefault: 3, resetGroupId: group.id }).values[0]!;
  service.commandValue(value.id, { action: "add", amount: 17 });
  service.createValue({ name: "Message", kind: "text", resetDefault: "Plain <text>", resetGroupId: null });
  const goal = service.createGoal({ name: "Goal", valueId: value.id, mode: "saved-baseline", baseline: 7, additionalAmount: 50 }).goals[0]!;
  service.setPins([value.id]);
  service.createCanvas({ name: "Canvas", enabled: true, order: 2, targetProfileId: "landscape", outputs: { browser: true, desktop: true }, elements: [
    { id: "image", kind: "image", order: 0, x: 0, y: 0, width: 100, height: 100, visible: true, stalePolicy: "retain-last", assetId: "asset-follow", fit: "contain" },
    { id: "progress", kind: "progress", order: 1, x: 100, y: 0, width: 100, height: 10, visible: true, stalePolicy: "retain-last", goalId: goal.id, orientation: "horizontal", direction: "forward", fillColor: "#FFFFFFFF", backgroundColor: "#000000FF", borderColor: "#000000FF", borderWidthPx: 0 },
    { id: "score", kind: "text", order: 2, x: 0, y: 100, width: 200, height: 100, visible: true, stalePolicy: "retain-last", binding: { kind: "value", valueId: value.id }, literalText: "", format: { thousandsSeparator: true, prefix: "Score: ", suffix: "", overflow: "wrap" }, style: { fontSizePx: 24, color: "#FFFFFFFF", fontWeight: 400, align: "left" } }
  ] });
  const canvas = repository.read().canvases[0]!;
  service.createCanvas({ name: "Second canvas", enabled: canvas.enabled, order: canvas.order + 1, targetProfileId: canvas.targetProfileId, outputs: canvas.outputs, elements: canvas.elements.filter(element => element.kind === "progress") });
  return repository;
}

describe("SqliteConfigurationSnapshotRepository", () => {
  let database: StreamJamsDatabase;

  beforeEach(() => {
    database = createInMemoryStreamJamsDatabase();
    seed(database);
  });

  afterEach(() => database.close());

  it("round-trips every saved data table, disables imported canvases and restores exact operational state", () => {
    const data = seedData(database);
    const before = data.read();
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const point = repository.captureRestorePoint();
    const snapshot = repository.snapshot();
    expect(repository.validate({ ...snapshot, appConfig: {} })).toEqual([]);
    data.mutate(state => { state.revision += 200; });
    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });
    // Open Data and Operator pages drop lower revisions, so a restore always moves the revision forward.
    expect(data.read()).toEqual({ ...before, revision: before.revision + 201, canvases: before.canvases.map(canvas => ({ ...canvas, enabled: false })) });
    repository.restoreRestorePoint(point);
    expect(data.read()).toEqual(before);
    const legacy = structuredClone(snapshot.tables);
    dataOverlayBackupTables.forEach(name => { delete legacy[name]; });
    repository.replace({ tables: legacy, assets: [seededAsset()] });
    expect(data.read()).toEqual({ revision: before.revision + 1, values: [], goals: [], resetGroups: [], canvases: [], pinnedValueIds: [] });
  });

  it("preserves Twitch source provenance in backups and rejects forged ownership before restore", () => {
    const service = new DataOverlayService(new SqliteDataOverlayRepository(database), { generateId: () => "followers", now: () => "2026-10-08T00:00:00Z" });
    service.createTwitchFollowerValue("Synthetic followers", "synthetic-broadcaster"); service.replaceTwitchFollowerTotal("synthetic-broadcaster", 990);
    const repository = new SqliteConfigurationSnapshotRepository(database.connection); const snapshot = repository.snapshot();
    expect(repository.validate({ ...snapshot, appConfig: {} })).toEqual([]);
    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });
    expect(service.getState().values[0]).toMatchObject({ content: 990, source: { provider: "twitch", kind: "follower-total", broadcasterId: "synthetic-broadcaster" } });
    const forged = structuredClone(snapshot); const row = forged.tables.data_values![0]!;
    row.document = JSON.stringify({ ...JSON.parse(String(row.document)), source: { provider: "twitch", kind: "follower-total", broadcasterId: "synthetic-broadcaster", accessToken: "forged" } });
    expect(repository.validate({ ...forged, appConfig: {} }).length).toBeGreaterThan(0);
  });
  it("roundtrips creator ownership and rejects stripped/forged provider metadata during preflight", () => {
    let id = 0;
    const service = new DataOverlayService(new SqliteDataOverlayRepository(database), { generateId: () => `creator-${++id}`, now: () => "2026-10-11T00:00:00Z" });
    const bound = service.createTwitchGoalBinding({ name: "Synthetic Creator Goal", binding: { mode: "pinned", goalId: "synthetic-twitch-goal" } }, "synthetic-account");
    service.applyTwitchCreatorGoals("synthetic-account", [{ valueId: bound.values[0]!.id, currentAmount: 42, targetAmount: 100 }]);
    const repository = new SqliteConfigurationSnapshotRepository(database.connection); const snapshot = repository.snapshot();
    const expected = service.getState();
    expect(repository.validate({ ...snapshot, appConfig: {} })).toEqual([]);
    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });
    const restored = { ...expected, revision: expected.revision + 1 };
    expect(service.getState()).toEqual(restored);
    for (const mutate of [
      (document: Record<string, unknown>) => { delete document.source; },
      (document: Record<string, unknown>) => { document.source = { provider: "twitch", kind: "creator-goal", token: "forged" }; }
    ]) {
      const forged = structuredClone(snapshot); const row = forged.tables.data_goals![0]!;
      const document = JSON.parse(String(row.document)); mutate(document); row.document = JSON.stringify(document);
      expect(repository.validate({ ...forged, appConfig: {} }).length).toBeGreaterThan(0);
      expect(service.getState()).toEqual(restored);
    }
    const invalidated = service.invalidateTwitchBindingsExcept("new-account");
    const invalidSnapshot = repository.snapshot(); repository.replace({ tables: invalidSnapshot.tables, assets: [seededAsset()] });
    expect(service.getState()).toEqual({ ...invalidated, revision: invalidated.revision + 1 });
  });
  it("rejects malformed state, mismatched or foreign references, duplicate names and incompatible images before mutation", () => {
    const data = seedData(database);
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const before = data.read();
    const edits: ((tables: ConfigurationBackupArchive["configuration"]["tables"]) => void)[] = [
      tables => { delete tables.data_pins; },
      tables => { tables.data_values![0]!.document = "{}"; },
      tables => { const row = tables.data_canvases![0]!; const document = JSON.parse(String(row.document));
        document.elements.find((element: { kind: string }) => element.kind === "text").binding.valueId = "foreign"; row.document = JSON.stringify(document); },
      tables => { tables.data_element_refs![0]!.value_id = "foreign"; },
      tables => { tables.data_element_refs!.push({ ...tables.data_element_refs![0]! }); },
      tables => { tables.data_pins![0]!.value_id = "foreign"; },
      tables => { tables.data_values![0]!.reset_group_id = "foreign"; },
      tables => { tables.asset_metadata![0]!.media_type = "audio"; },
      tables => { const row = tables.data_values![0]!; const document = JSON.parse(String(row.document));
        tables.data_values!.push({ ...row, id: "duplicate", document: JSON.stringify({ ...document, id: "duplicate", name: ` ${document.name.toUpperCase()} ` }) }); },
      tables => { const row = tables.data_values![0]!; const document = JSON.parse(String(row.document));
        row.document = JSON.stringify({ ...document, kind: "text" }); }
    ];
    for (const edit of edits) {
      const tables = structuredClone(snapshot.tables); edit(tables);
      expect(repository.validate({ ...snapshot, appConfig: {}, tables }).length).toBeGreaterThan(0);
      expect(() => repository.replace({ tables, assets: [seededAsset()] })).toThrow("Invalid backup configuration");
      expect(data.read()).toEqual(before);
    }
  });

  it("names the canvas and asset when a canvas image is not a still image", () => {
    seedData(database);
    database.connection.prepare("UPDATE asset_metadata SET media_type = 'gif' WHERE id = 'asset-follow'").run();
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    expect(repository.validate({ ...repository.snapshot(), appConfig: {} })).toContain('Data Overlays canvas "Canvas" uses asset "asset-follow", which is missing or is not a still image.');
  });

  it("rolls back an injected write failure without changing data canvas enablement, revisions or content", () => {
    const data = seedData(database);
    const before = data.read();
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    database.connection.exec("CREATE TRIGGER reject_data_restore BEFORE INSERT ON data_pins BEGIN SELECT RAISE(ABORT, 'restore failed'); END;");
    expect(() => repository.replace({ tables: snapshot.tables, assets: [seededAsset()] })).toThrow("restore failed");
    expect(data.read()).toEqual(before);
  });

  it("excludes all retired output metadata while preserving ordinary Videos", () => {
    for (const [id, moduleId, purpose, scope] of [["video-test", "videos", "test", "module"], ["video-live", "videos", "live", "module"], ["unified-test", null, "test", "unified"]] as const) {
      database.connection.prepare("INSERT INTO overlay_keys (id,overlay_id,module_id,purpose,scope,key_hash,created_at,revoked_at,target_profile_id) VALUES (?,'default',?,?,?,?,'old',NULL,NULL)")
        .run(id, moduleId, purpose, scope, id.padEnd(64, "a"));
    }
    const outputs = new SqliteConfigurationSnapshotRepository(database.connection).snapshot().overlayOutputs;
    expect(outputs.some(output => output.scope === "unified" || output.purpose === "test")).toBe(false);
    expect(outputs).toContainEqual({ overlayId: "default", scope: "module", moduleId: "videos", purpose: "live", targetProfileId: null });
    expect(outputs.some(output => output.moduleId === "videos" && output.purpose === "test")).toBe(false);
  });

  it("blocks credential-bearing legacy provider exports and imports with safe errors", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const configuration = JSON.stringify({ protocol: "ws", host: "user:secret-sentinel@remote.example", port: 8080, endpoint: "/" });
    database.connection.prepare("UPDATE provider_registrations SET kind = 'streamerbot', non_secret_config_json = ?").run(configuration);
    const restorePoint = repository.captureRestorePoint();
    expect(() => repository.snapshot()).toThrow("replacement before backup export");
    repository.restoreRestorePoint(restorePoint);
    expect(database.connection.prepare("SELECT non_secret_config_json FROM provider_registrations").get()?.non_secret_config_json).toBe(configuration);
    const tables = { ...snapshot.tables, provider_registrations: snapshot.tables.provider_registrations!.map(row => ({ ...row, kind: "streamerbot", non_secret_config_json: configuration })) };
    const errors = repository.validate({ ...snapshot, appConfig: {}, tables });
    expect(errors).toContain("Provider connection settings require replacement with credential-free local settings.");
    expect(JSON.stringify(errors)).not.toContain("secret-sentinel");
  });

  it("exports password-configured providers without secrets and preserves local consent", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    for (const consent of [false, true]) {
      const configuration = JSON.stringify({ protocol: "ws", host: "127.0.0.1", port: 8080, endpoint: "/", allowUnauthenticatedLocalConnection: consent });
      database.connection.prepare("UPDATE provider_registrations SET kind = 'streamerbot', non_secret_config_json = ?").run(configuration);
      const snapshot = repository.snapshot();
      expect(repository.validate({ ...snapshot, appConfig: {} })).toEqual([]);
      expect(snapshot.tables.provider_registrations?.[0]?.non_secret_config_json).toBe(configuration);
      expect(snapshot.tables.provider_registrations?.[0]).not.toHaveProperty("secret_ref_json");
      expect(JSON.stringify(snapshot)).not.toContain('"password"');
    }
  });

  it("preserves set membership through portable restore and restores pre-set backups into Default", async () => {
    const effects = new SqliteEffectRepository(database.connection);
    const sets = new SqliteEffectSetRepository(database.connection, effects);
    await sets.create({ id: "other", name: "Other" });
    const draft = createScreenEffectDocument({ id: "effect-set", name: "Set effect", defaultVariantId: "variant-set" });
    const effect = { ...draft, variants: [{ ...draft.variants[0]!, visual: {
      mediaType: "image" as const, assetId: "asset-follow", layout: { x: 0, y: 0, width: 1920, height: 1080, zIndex: 0 }
    }, visualOutputs: { browserSource: true, desktop: false } }] };
    await sets.createEffect(effect, "other");
    await sets.activate("other");
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    expect(repository.validate({ appConfig: {}, ...snapshot })).toEqual([]);
    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });
    expect(await effects.listActive()).toEqual([effect]);
    expect((await sets.list()).find((set) => set.id === "other")?.effectIds).toEqual([effect.id]);
    const restorePoint = repository.captureRestorePoint();
    await sets.activate("screen-effects-default");
    repository.restoreRestorePoint(restorePoint);
    expect((await sets.list()).find((set) => set.active)?.id).toBe("other");
    const legacy = structuredClone(snapshot.tables);
    delete legacy.screen_effect_sets;
    delete legacy.screen_effect_set_memberships;
    repository.replace({ tables: legacy, assets: [seededAsset()] });
    expect(await sets.list()).toEqual([{ id: "screen-effects-default", name: "Default", active: true, effectIds: [effect.id] }]);
    const invalid = structuredClone(snapshot);
    invalid.tables.screen_effect_set_memberships = [];
    expect(repository.validate({ appConfig: {}, ...invalid })).toContain("Every Screen Effect must belong to exactly one set.");
  });

  it("restores legacy videos silently and persists current explicit soundtrack fields", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const row = snapshot.tables.alert_editor_documents![0]!;
    const document = JSON.parse(String(row.document_json));
    delete document.schemaVersion;
    document.layers = [{ ...document.layers[0], type: "video", assetId: "asset-follow" }];
    row.document_json = JSON.stringify(document);
    expect(repository.validate({ appConfig: {}, ...snapshot })).toEqual([]);
    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });
    const restored = JSON.parse(String(database.connection.prepare("SELECT document_json FROM alert_editor_documents").get()!.document_json));
    expect(restored).toMatchObject({ schemaVersion: 1, layers: [{ playEmbeddedAudio: false, audioVolume: 1 }] });
    row.document_json = JSON.stringify({ ...restored, layers: [{ ...restored.layers[0], playEmbeddedAudio: true, audioVolume: 0.4 }] });
    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });
    expect(JSON.parse(String(repository.snapshot().tables.alert_editor_documents![0]!.document_json))).toMatchObject({ layers: [{ playEmbeddedAudio: true, audioVolume: 0.4 }] });
    row.document_json = JSON.stringify({ ...restored, schemaVersion: 2 });
    expect(repository.validate({ appConfig: {}, ...snapshot }).length).toBeGreaterThan(0);
  });

  it("snapshots the explicit allowlist without provider or route-key secrets", () => {
    const snapshot = new SqliteConfigurationSnapshotRepository(database.connection).snapshot();

    expect(Object.keys(snapshot.tables)).toEqual([
      "overlay_module_config",
      "overlay_surfaces",
      "alert_collections",
      "alert_rules",
      "asset_metadata",
      "provider_registrations",
      "alert_rule_collections",
      "alert_rule_conditions",
      "alert_variants",
      "alert_set_metadata",
      "alert_rule_management_metadata",
      "asset_library_metadata",
      "audio_output_routes",
      "timer_definitions",
      "timer_audio_routes",
      "screen_effect_sets",
      "screen_effects",
      "screen_effect_set_memberships",
      "screen_effect_variants",
      "screen_effect_bindings",
      "screen_effect_audio_routes",
      "module_playback_settings",
      "event_bus_settings",
      "alert_editor_documents",
      ...dataOverlayBackupTables,
      "data_templates",
      "alert_moderation_settings"
    ]);
    expect(snapshot.tables.provider_registrations?.[0]).toMatchObject({
      id: "provider-twitch",
      active: 1,
      connection_state: "disconnected",
      intake_state: "inactive",
      validated_at: null,
      error_json: null
    });
    expect(snapshot.tables.provider_registrations?.[0]).not.toHaveProperty("secret_ref_json");
    expect(snapshot.tables.alert_set_metadata).toEqual([
      { set_id: "set-default", starter: 0, starter_review_state: "complete" }
    ]);
    expect(snapshot.tables.asset_metadata?.[0]).not.toHaveProperty("storage_path");
    expect(snapshot.tables.alert_moderation_settings).toEqual([{
      id: 1,
      rendered_max_length: 240,
      rendered_blocked_terms_json: "[]",
      rendered_strip_urls: 0,
      tts_max_length: 180,
      tts_blocked_terms_json: "[]",
      tts_strip_urls: 1
    }]);
    expect(snapshot.overlayOutputs).toEqual([
      { overlayId: "default", scope: "module", moduleId: "alerts", purpose: "live", targetProfileId: "landscape" }
    ]);
    expect(JSON.stringify(snapshot)).not.toContain("credential/provider-token");
    expect(JSON.stringify(snapshot)).not.toContain("route-hash");
    expect(JSON.parse(String(snapshot.tables.alert_editor_documents?.[0]?.document_json))).toMatchObject({
      layers: [{
        textStyle: compatibilityAlertTextStyle,
        boxStyle: compatibilityAlertTextBoxStyle
      }]
    });
  });

  it("ignores legacy set profile columns while preserving authoritative alert documents", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const alertDocument = snapshot.tables.alert_editor_documents![0]!.document_json;
    snapshot.tables.alert_set_metadata = snapshot.tables.alert_set_metadata!.map((row) => ({
      ...row,
      landscape_enabled: 1,
      landscape_review_state: "ready",
      vertical_enabled: 0,
      vertical_review_state: "needs-review"
    }));

    expect(repository.validate({ appConfig: {}, ...snapshot })).toEqual([]);
    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });

    expect(repository.snapshot().tables.alert_set_metadata).toEqual([
      { set_id: "set-default", starter: 0, starter_review_state: "complete" }
    ]);
    expect(JSON.parse(String(repository.snapshot().tables.alert_editor_documents![0]!.document_json)).targetProfiles)
      .toEqual(JSON.parse(String(alertDocument)).targetProfiles);
  });

  it("round-trips portable Screen Effects disabled and accepts legacy snapshots without effect tables", async () => {
    const effects = new SqliteEffectRepository(database.connection);
    database.connection.prepare("INSERT INTO audio_output_routes (id, name, device_id, device_label) VALUES (?, ?, ?, ?)").run(
      "route-effect",
      "Effect headphones",
      "machine-only-effect-device",
      "Machine effect headphones"
    );
    const draft = createScreenEffectDocument({
      id: "effect-backup",
      name: "Backup effect",
      defaultVariantId: "variant-backup"
    });
    const saved = {
      ...draft,
      enabled: true,
      variants: [{
        ...draft.variants[0]!,
        visual: {
          mediaType: "image" as const,
          assetId: "asset-follow",
          layout: { x: 0, y: 0, width: 1920, height: 1080, zIndex: 0 }
        },
        outputs: { browserSource: false, deviceRouteIds: ["route-effect"] },
        visualOutputs: { browserSource: true, desktop: true }
      }]
    };
    await effects.save(saved);
    database.connection.prepare(
      "UPDATE module_playback_settings SET paused = 1, cooldown_seconds = 7 WHERE module_id = 'screen-effects'"
    ).run();
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const restorePoint = repository.captureRestorePoint();
    const snapshot = repository.snapshot();

    expect(snapshot.tables.screen_effects).toEqual([
      expect.objectContaining({ id: saved.id, enabled: 0 })
    ]);
    expect(snapshot.tables.screen_effect_variants).toHaveLength(1);
    expect(snapshot.tables.screen_effect_bindings).toEqual([]);
    expect(snapshot.tables.screen_effect_audio_routes).toEqual([
      { variant_id: "variant-backup", route_id: "route-effect", position: 0 }
    ]);
    expect(snapshot.tables.audio_output_routes).toEqual([
      { id: "route-effect", name: "Effect headphones", device_id: null, device_label: null, auto_follow_device_name: 0 }
    ]);
    expect(JSON.stringify(snapshot)).not.toContain("machine-only-effect-device");
    expect(snapshot.tables.module_playback_settings).toEqual([
      expect.objectContaining({ module_id: "alerts", paused: 0, cooldown_seconds: 0 }),
      expect.objectContaining({ module_id: "screen-effects", paused: 1, cooldown_seconds: 7 })
    ]);
    expect(repository.validate({ appConfig: {}, ...snapshot })).toEqual([]);
    const enabledPortableEffect = structuredClone(snapshot.tables);
    enabledPortableEffect.screen_effects![0]!.enabled = 1;
    expect(repository.validate({ appConfig: {}, ...snapshot, tables: enabledPortableEffect }).join(" "))
      .toMatch(/disabled in a portable backup/iu);
    const mismatchedVariant = structuredClone(snapshot.tables);
    mismatchedVariant.screen_effect_variants![0]!.visual_asset_id = "missing-asset";
    expect(repository.validate({ appConfig: {}, ...snapshot, tables: mismatchedVariant })).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/does not match its document JSON/iu),
        expect.stringMatching(/missing asset_metadata/iu)
      ])
    );
    const partialEffectTables = structuredClone(snapshot.tables);
    delete partialEffectTables.screen_effect_bindings;
    expect(repository.validate({ appConfig: {}, ...snapshot, tables: partialEffectTables }).join(" "))
      .toMatch(/Screen Effects backup tables are incomplete/iu);

    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });
    await expect(effects.find(saved.id)).resolves.toEqual({ ...saved, enabled: false });
    expect(database.connection.prepare(
      "SELECT device_id, device_label FROM audio_output_routes WHERE id = 'route-effect'"
    ).get()).toEqual({ device_id: null, device_label: null });
    repository.restoreRestorePoint(restorePoint);
    await expect(effects.find(saved.id)).resolves.toEqual(saved);

    const legacyTables = structuredClone(snapshot.tables);
    delete legacyTables.screen_effect_sets;
    delete legacyTables.screen_effect_set_memberships;
    delete legacyTables.screen_effects;
    delete legacyTables.screen_effect_variants;
    delete legacyTables.screen_effect_bindings;
    delete legacyTables.screen_effect_audio_routes;
    delete legacyTables.module_playback_settings;
    expect(repository.validate({ appConfig: {}, ...snapshot, tables: legacyTables })).toEqual([]);
    repository.replace({ tables: legacyTables, assets: [seededAsset()] });
    await expect(effects.list()).resolves.toEqual([]);
    expect(database.connection.prepare(
      "SELECT module_id, paused, cooldown_seconds FROM module_playback_settings"
    ).all()).toEqual([
      { module_id: "alerts", paused: 0, cooldown_seconds: 0 },
      { module_id: "screen-effects", paused: 0, cooldown_seconds: 0 }
    ]);
  });

  it("exports unbound desktop settings and preserves local bindings only in rollback points", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const local = { id: "desktop:primary", kind: "desktop", enabled: true, displayId: "private-monitor", displayLabel: "VG27A", autoFollowDisplayName: true, opacity: 0.4,
      layers: [{ moduleId: "alerts", visible: true }] };
    database.connection.prepare("UPDATE overlay_surfaces SET configuration_json = ?").run(JSON.stringify(local));
    const point = repository.captureRestorePoint();
    const snapshot = repository.snapshot();
    const portable = { ...local, enabled: false, displayId: null, displayLabel: null, autoFollowDisplayName: false };
    expect(JSON.parse(String(snapshot.tables.overlay_surfaces?.[0]?.configuration_json))).toEqual(portable);
    expect(JSON.stringify(snapshot)).not.toContain("private-monitor");
    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });
    expect(JSON.parse(String(database.connection.prepare("SELECT configuration_json FROM overlay_surfaces").get()?.configuration_json))).toEqual(portable);
    repository.restoreRestorePoint(point);
    expect(JSON.parse(String(database.connection.prepare("SELECT configuration_json FROM overlay_surfaces").get()?.configuration_json))).toEqual(local);
    snapshot.tables.overlay_surfaces![0]!.configuration_json = JSON.stringify(local);
    expect(() => repository.replace({ tables: snapshot.tables, assets: [seededAsset()] })).toThrow(/disabled and unbound/i);
    expect(JSON.parse(String(database.connection.prepare("SELECT configuration_json FROM overlay_surfaces").get()?.configuration_json))).toEqual(local);
  });

  it("restores legacy tables to a disabled desktop and rejects secret-bearing surface records atomically", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    delete snapshot.tables.overlay_surfaces;
    expect(repository.validate({ appConfig: {}, ...snapshot })).toEqual([]);
    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });
    const after = repository.snapshot();
    expect(JSON.parse(String(after.tables.overlay_surfaces?.[0]?.configuration_json))).toMatchObject({ enabled: false, displayId: null });
    const corrupt = structuredClone(after.tables);
    const row = corrupt.overlay_surfaces![0]!;
    row.configuration_json = JSON.stringify({ ...JSON.parse(String(row.configuration_json)), generation: 1 });
    expect(() => repository.replace({ tables: corrupt, assets: [seededAsset()] })).toThrow();
    expect(repository.snapshot()).toEqual(after);
    database.connection.exec("CREATE TRIGGER fail_surface_restore BEFORE INSERT ON overlay_surfaces BEGIN SELECT RAISE(ABORT, 'restore failed'); END");
    expect(() => repository.replace({ tables: after.tables, assets: [seededAsset()] })).toThrow("restore failed");
    expect(repository.snapshot()).toEqual(after);
  });

  it("exports portable route identities without bindings and restores exact local bindings on rollback", () => {
    const db = database.connection;
    db.prepare("INSERT INTO audio_output_routes (id, name, device_id, device_label, auto_follow_device_name) VALUES (?, ?, ?, ?, ?)").run("route-a", "Private", "machine-only-device", "Machine headphones", 1);
    const outputs = { browserSource: false, deviceRouteIds: ["route-a"] };
    db.prepare("UPDATE alert_editor_documents SET document_json = ?").run(JSON.stringify({ ...editorDocument(), outputs }));
    const repository = new SqliteConfigurationSnapshotRepository(db);
    const restorePoint = repository.captureRestorePoint();
    const snapshot = repository.snapshot();
    expect(snapshot.tables.audio_output_routes).toEqual([{ id: "route-a", name: "Private", device_id: null, device_label: null, auto_follow_device_name: 0 }]);
    expect(JSON.stringify(snapshot)).not.toContain("machine-only-device");
    expect(JSON.stringify(snapshot)).not.toContain("Machine headphones");
    expect(JSON.parse(String(snapshot.tables.alert_editor_documents?.[0]?.document_json)).outputs).toEqual(outputs);
    expect(repository.validate({ appConfig: {}, ...snapshot })).toEqual([]);
    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });
    expect(db.prepare("SELECT device_id, device_label FROM audio_output_routes").get()).toEqual({ device_id: null, device_label: null });
    repository.restoreRestorePoint(restorePoint);
    expect(db.prepare("SELECT device_id, device_label FROM audio_output_routes").get()).toEqual({ device_id: "machine-only-device", device_label: "Machine headphones" });
  });

  it("rejects unknown route references, portable hardware bindings, and NOCASE name conflicts before replacement", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const route = { id: "route-a", name: "Private", device_id: null, device_label: null, auto_follow_device_name: 0 };
    const withMissingRoute = { ...snapshot.tables, audio_output_routes: [], alert_editor_documents: [
      { alert_id: "alert-follow", updated_at: "2026-09-05", document_json: JSON.stringify({ ...editorDocument(), outputs: { browserSource: false, deviceRouteIds: ["missing"] } }) }
    ] };
    for (const [tables, expected] of [
      [withMissingRoute, /missing audio route/i],
      [{ ...snapshot.tables, audio_output_routes: [{ ...route, device_id: "device", device_label: "Headphones" }] }, /unbound/i],
      [{ ...snapshot.tables, audio_output_routes: [route, { ...route, id: "b", name: "PRIVATE" }] }, /route name/i]
    ] satisfies Array<[ConfigurationBackupArchive["configuration"]["tables"], RegExp]>) {
      expect(repository.validate({ appConfig: {}, ...snapshot, tables }).join(" ")).toMatch(expected);
      expect(() => repository.replace({ tables, assets: [seededAsset()] })).toThrow();
      expect(repository.snapshot()).toEqual(snapshot);
    }
    // SQLite NOCASE folds ASCII only: do not invent a broader locale-dependent identity.
    expect(repository.validate({ appConfig: {}, ...snapshot, tables: { ...snapshot.tables, audio_output_routes: [
      { ...route, name: "Ä" }, { ...route, id: "b", name: "ä" }
    ] } })).toEqual([]);
  });

  it("round-trips non-default text, box, and shape styles through a portable snapshot", () => {
    const expected = styledEditorDocument();
    database.connection.prepare(
      "UPDATE alert_editor_documents SET document_json = ? WHERE alert_id = ?"
    ).run(JSON.stringify(expected), expected.id);
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const configuration: ConfigurationBackupArchive["configuration"] = {
      appConfig: {},
      ...snapshot
    };

    expect(repository.validate(configuration)).toEqual([]);
    repository.replace({
      tables: snapshot.tables,
      assets: [seededAsset()]
    });

    const row = database.connection.prepare(
      "SELECT document_json FROM alert_editor_documents WHERE alert_id = ?"
    ).get(expected.id) as { readonly document_json: string } | undefined;
    expect(row).toBeDefined();
    expect(JSON.parse(String(row?.document_json))).toEqual(expected);
  });

  it("keeps Twitch account state only in operational rollback points", () => {
    database.connection.prepare(
      "INSERT INTO twitch_accounts (account_id, login, display_name, scopes_json, connected_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run("old-account", "old", "Old", "[]", "2026-07-15T04:00:00.000Z", "2026-07-15T04:00:00.000Z");
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const portable = repository.snapshot();
    const restorePoint = repository.captureRestorePoint();

    expect(portable.tables).not.toHaveProperty("twitch_accounts");
    repository.replace({
      tables: portable.tables,
      assets: [seededAsset()]
    });
    expect(database.connection.prepare("SELECT account_id FROM twitch_accounts").all()).toEqual([]);

    repository.restoreRestorePoint(restorePoint);
    expect(database.connection.prepare("SELECT account_id FROM twitch_accounts").all()).toEqual([
      { account_id: "old-account" }
    ]);
  });

  it("preserves saved variant order when ids sort differently", () => {
    database.connection.prepare(
      `INSERT INTO alert_variants (
        id, rule_id, name, enabled, weight, visual_asset_id, audio_asset_id,
        text_template, tts_config_json, duration_ms, layout_json,
        conditions_json, priority, variant_order
      )
      SELECT ?, rule_id, ?, enabled, weight, visual_asset_id, audio_asset_id,
        text_template, tts_config_json, duration_ms, layout_json,
        conditions_json, priority, ?
      FROM alert_variants WHERE id = ?`
    ).run("variant-aaa", "Later", 1, "variant-follow");

    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();

    expect(snapshot.tables.alert_variants).toEqual([
      expect.objectContaining({ id: "variant-follow", variant_order: 0 }),
      expect.objectContaining({ id: "variant-aaa", variant_order: 1 })
    ]);

    repository.replace({
      tables: snapshot.tables,
      assets: [seededAsset()]
    });
    expect(database.connection.prepare(
      "SELECT id, variant_order FROM alert_variants ORDER BY variant_order, id"
    ).all()).toEqual([
      { id: "variant-follow", variant_order: 0 },
      { id: "variant-aaa", variant_order: 1 }
    ]);
  });

  it("keeps portable table mappings aligned with migrated columns", async () => {
    await seedEveryTable(database);
    const snapshot = new SqliteConfigurationSnapshotRepository(database.connection).snapshot();
    const intentionallyExcludedColumns = new Map([
      ["asset_metadata", new Set(["storage_path"])],
      ["provider_registrations", new Set(["secret_ref_json"])],
      ["alert_moderation_settings", new Set(["updated_at"])]
    ]);
    const localOnlyColumnsClearedOnExport = new Map([
      ["audio_output_routes", new Set(["device_id", "device_label"])]
    ]);

    for (const [tableName, rows] of Object.entries(snapshot.tables)) {
      const firstRow = rows[0];
      if (firstRow === undefined) throw new Error(`Seeded row required for ${tableName}`);
      const excluded = intentionallyExcludedColumns.get(tableName) ?? new Set<string>();
      const migratedColumns = database.connection
        .prepare(`PRAGMA table_xinfo(${tableName})`)
        .all()
        .map((row) => String(row.name))
        .filter((name) => !excluded.has(name));

      expect(Object.keys(firstRow), tableName).toEqual(migratedColumns);
      for (const column of localOnlyColumnsClearedOnExport.get(tableName) ?? []) {
        expect(firstRow[column], `${tableName}.${column} is local-only`).toBeNull();
      }
    }
  });

  it("round-trips nullable JSON columns as SQL null", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const configuration: ConfigurationBackupArchive["configuration"] = {
      appConfig: {},
      ...snapshot
    };

    expect(snapshot.tables.alert_variants?.[0]?.tts_config_json).toBeNull();
    expect(repository.validate(configuration)).toEqual([]);
    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });
    expect(database.connection.prepare("SELECT tts_config_json FROM alert_variants").get()).toEqual({
      tts_config_json: null
    });
  });

  it("reports unknown tables, invalid columns, and broken soft asset references", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const configuration: ConfigurationBackupArchive["configuration"] = {
      appConfig: {},
      ...snapshot,
      tables: {
        ...snapshot.tables,
        alert_variants: snapshot.tables.alert_variants?.map((row) => ({ ...row, visual_asset_id: "missing-asset", extra: true })) ?? [],
        provider_registrations: snapshot.tables.provider_registrations?.map((row) => ({ ...row, non_secret_config_json: '{"accessToken":"must-not-export"}' })) ?? [],
        unexpected: []
      }
    };

    expect(repository.validate(configuration)).toEqual(expect.arrayContaining([
      expect.stringContaining("unexpected"),
      expect.stringContaining("extra"),
      expect.stringContaining("missing-asset"),
      expect.stringContaining("forbidden secret field")
    ]));
  });

  it("rejects missing, duplicate, malformed, and secret-shaped moderation policy rows", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const [policy] = snapshot.tables.alert_moderation_settings ?? [];
    if (policy === undefined) throw new Error("Seeded moderation policy is required");
    const configuration: ConfigurationBackupArchive["configuration"] = {
      appConfig: {},
      ...snapshot,
      tables: {
        ...snapshot.tables,
        alert_moderation_settings: [
          { ...policy, id: 2, rendered_max_length: 10_001, rendered_strip_urls: 2, rendered_blocked_terms_json: "[1]", credential: "viewer-secret" },
          { ...policy, tts_max_length: 1.5, tts_strip_urls: -1, tts_blocked_terms_json: "{}" }
        ]
      }
    };

    expect(repository.validate(configuration)).toEqual(expect.arrayContaining([
      expect.stringContaining("unsupported columns: credential"),
      expect.stringContaining("must contain exactly one row"),
      expect.stringContaining("id must equal 1"),
      expect.stringContaining("invalid moderation settings")
    ]));

    const missing = {
      ...configuration,
      tables: { ...configuration.tables, alert_moderation_settings: [] }
    };
    expect(repository.validate(missing)).toContain("alert_moderation_settings must contain exactly one row.");
  });

  it("rejects negative and duplicate per-rule variant order values", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const [variant] = snapshot.tables.alert_variants ?? [];
    if (variant === undefined) throw new Error("Seeded variant is required");
    const configuration: ConfigurationBackupArchive["configuration"] = {
      appConfig: {},
      ...snapshot,
      tables: {
        ...snapshot.tables,
        alert_variants: [
          { ...variant, variant_order: -1 },
          { ...variant, id: "variant-second", variant_order: -1 }
        ]
      }
    };

    expect(repository.validate(configuration)).toEqual(expect.arrayContaining([
      expect.stringContaining("variant_order must be a non-negative integer"),
      expect.stringContaining("duplicates the unique key (rule_id, variant_order)")
    ]));
  });

  it("rejects semantically invalid alert, editor, provider, and asset metadata rows", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const configuration: ConfigurationBackupArchive["configuration"] = {
      appConfig: {},
      ...snapshot,
      tables: {
        ...snapshot.tables,
        alert_rules: snapshot.tables.alert_rules?.map((row) => ({ ...row, event_type: "not-an-event" })) ?? [],
        alert_editor_documents: snapshot.tables.alert_editor_documents?.map((row) => ({ ...row, document_json: "{}" })) ?? [],
        asset_library_metadata: snapshot.tables.asset_library_metadata?.map((row) => ({ ...row, tags_json: '{"not":"tags"}' })) ?? [],
        provider_registrations: snapshot.tables.provider_registrations?.map((row) => ({ ...row, kind: "unknown-provider" })) ?? []
      }
    };

    expect(repository.validate(configuration)).toEqual(expect.arrayContaining([
      expect.stringContaining("alert_rules"),
      expect.stringContaining("alert_editor_documents"),
      expect.stringContaining("asset_library_metadata"),
      expect.stringContaining("provider_registrations")
    ]));
  });

  it("validates and restores a variation-keyed editor document", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const variationDocument = {
      ...editorDocument(),
      id: "variant-follow",
      kind: "variation",
      parentAlertId: "alert-follow"
    };
    const tables = {
      ...snapshot.tables,
      alert_editor_documents: [
        ...(snapshot.tables.alert_editor_documents ?? []),
        {
          alert_id: "variant-follow",
          document_json: JSON.stringify(variationDocument),
          updated_at: "2026-07-15T04:00:00.000Z"
        }
      ]
    };
    const configuration: ConfigurationBackupArchive["configuration"] = {
      appConfig: {},
      tables,
      providerReconnectMetadata: [],
      overlayOutputs: []
    };

    expect(repository.validate(configuration)).toEqual([]);
    repository.replace({ tables, assets: [seededAsset()] });
    expect(database.connection.prepare("SELECT alert_id FROM alert_editor_documents ORDER BY alert_id").all()).toEqual([
      { alert_id: "alert-follow" },
      { alert_id: "variant-follow" }
    ]);
  });

  it("rejects duplicate keys and multiple active sets or providers before insertion", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const [firstCollection] = snapshot.tables.alert_collections ?? [];
    const [firstProvider] = snapshot.tables.provider_registrations ?? [];
    if (firstCollection === undefined || firstProvider === undefined) {
      throw new Error("Seeded collection and provider are required");
    }
    const configuration: ConfigurationBackupArchive["configuration"] = {
      appConfig: {},
      ...snapshot,
      tables: {
        ...snapshot.tables,
        alert_collections: [
          firstCollection,
          { ...firstCollection, id: "set-second", name: "EVERYDAY", enabled: 1 }
        ],
        provider_registrations: [
          firstProvider,
          { ...firstProvider, id: "provider-second", name: "Second Twitch", active: 1 }
        ]
      }
    };

    expect(repository.validate(configuration)).toEqual(expect.arrayContaining([
      expect.stringContaining("name case-insensitively"),
      expect.stringContaining("more than one active alert set"),
      expect.stringContaining('active event source of kind "twitch"')
    ]));
  });

  it("accepts one active event source per kind and one active provider for other capabilities", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const insert = database.connection.prepare(`INSERT INTO provider_registrations
      (id, name, kind, capability, non_secret_config_json, secret_ref_json, active, connection_state, intake_state, validated_at, error_json, available_voices_json, tts_safety_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?, 'disconnected', ?, NULL, NULL, '[]', NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z')`);
    database.connection.prepare("UPDATE provider_registrations SET active = 0").run();
    const local = (port: number, endpoint: string) => JSON.stringify({ protocol: "ws", host: "127.0.0.1", port, endpoint });
    insert.run("active-twitch", "Twitch", "twitch", "event-source", "{}", 1, "inactive");
    insert.run("active-streamerbot", "Streamer.bot", "streamerbot", "event-source", local(8080, "/"), 1, "inactive");
    insert.run("active-speakerbot", "Speaker.bot", "speakerbot", "tts", local(7580, "/speak"), 1, null);
    const snapshot = repository.snapshot();
    const validate = (providers: Record<string, unknown>[]) => repository.validate({ appConfig: {}, ...snapshot, tables: { ...snapshot.tables, provider_registrations: providers } });
    const providers = snapshot.tables.provider_registrations!;
    const copyOf = (id: string) => ({ ...providers.find(row => row.id === id)!, id: "copy", name: "Copy" });

    expect(validate(providers)).toEqual([]);
    expect(validate([...providers, copyOf("active-streamerbot")])).toEqual([expect.stringContaining('active event source of kind "streamerbot"')]);
    expect(validate([...providers, copyOf("active-speakerbot")])).toEqual([expect.stringContaining('active provider for capability "tts"')]);
  });

  it("requires at least one alert set and exactly one active alert set", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const withoutSets: ConfigurationBackupArchive["configuration"] = {
      appConfig: {},
      ...snapshot,
      tables: {
        ...snapshot.tables,
        alert_collections: [],
        alert_rule_collections: [],
        alert_set_metadata: []
      }
    };
    const withoutActiveSet: ConfigurationBackupArchive["configuration"] = {
      appConfig: {},
      ...snapshot,
      tables: {
        ...snapshot.tables,
        alert_collections: snapshot.tables.alert_collections?.map((row) => ({ ...row, enabled: 0 })) ?? []
      }
    };

    expect(repository.validate(withoutSets)).toEqual(expect.arrayContaining([
      "alert_collections must contain at least one alert set.",
      "alert_collections must contain exactly one active alert set."
    ]));
    expect(repository.validate(withoutActiveSet)).toContain(
      "alert_collections must contain exactly one active alert set."
    );
  });

  it("replaces all owned rows in one transaction and removes existing route keys", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();
    const tables = structuredClone(snapshot.tables);
    tables.alert_collections = [{ id: "set-restored", name: "Restored", enabled: 1 }];
    tables.alert_rules = [];
    tables.alert_rule_collections = [];
    tables.alert_rule_conditions = [];
    tables.alert_variants = [];
    tables.alert_set_metadata = [{ set_id: "set-restored", starter: 0, starter_review_state: "complete" }];
    tables.alert_rule_management_metadata = [];
    tables.alert_editor_documents = [];
    tables.asset_metadata = [{ id: "asset-restored", original_file_name: "restored.png", media_type: "image", mime_type: "image/png", size_bytes: 8, checksum: `sha256:${"a".repeat(64)}` }];
    tables.asset_library_metadata = [{ asset_id: "asset-restored", display_name: "Restored", tags_json: "[]", created_at: "2026-07-15T05:00:00.000Z", updated_at: "2026-07-15T05:00:00.000Z" }];

    repository.replace({
      tables,
      assets: [{ id: "asset-restored", originalFileName: "restored.png", mediaType: "image", mimeType: "image/png", sizeBytes: 8, checksum: `sha256:${"a".repeat(64)}`, storagePath: "image/asset-restored-restore.png", durationMs: null }]
    });

    expect(database.connection.prepare("SELECT id FROM alert_collections").all()).toEqual([{ id: "set-restored" }]);
    expect(database.connection.prepare("SELECT id, storage_path FROM asset_metadata").all()).toEqual([{ id: "asset-restored", storage_path: "image/asset-restored-restore.png" }]);
    expect(database.connection.prepare("SELECT id FROM overlay_keys").all()).toEqual([]);
  });

  it("restores a rollback point with provider secret mappings and overlay route keys intact", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const restorePoint = repository.captureRestorePoint();

    database.connection.prepare("DELETE FROM overlay_keys").run();
    database.connection.prepare("UPDATE provider_registrations SET secret_ref_json = '{}', connection_state = 'disconnected'").run();
    repository.restoreRestorePoint(restorePoint);

    expect(database.connection.prepare("SELECT secret_ref_json, connection_state FROM provider_registrations").get()).toEqual({
      secret_ref_json: '{"namespace":"provider","name":"token"}',
      connection_state: "connected"
    });
    expect(database.connection.prepare("SELECT key_hash, route_key_secret_ref_json FROM overlay_keys").get()).toEqual({
      key_hash: "route-hash",
      route_key_secret_ref_json: '{"namespace":"overlay-route-key","name":"key-live"}'
    });
  });

  it("excludes Timer automation credentials, clears them on restore, and preserves them on rollback", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    database.connection.prepare(`INSERT INTO timer_automation_credential
      (singleton_id, verifier, created_at, rotated_at, revoked_at) VALUES (1, ?, ?, NULL, NULL)`)
      .run("secret-verifier-value-123", "2026-07-15T04:00:00.000Z");
    const snapshot = repository.snapshot();
    expect(snapshot.tables).not.toHaveProperty("timer_automation_credential");

    const restorePoint = repository.captureRestorePoint();
    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });
    expect(database.connection.prepare("SELECT COUNT(*) AS count FROM timer_automation_credential").get()).toEqual({ count: 0 });

    repository.restoreRestorePoint(restorePoint);
    expect(database.connection.prepare("SELECT verifier FROM timer_automation_credential").get()).toEqual({ verifier: "secret-verifier-value-123" });
  });

  it("round-trips portable Timer definitions and rejects missing Timer assets or routes", () => {
    database.connection.prepare("INSERT INTO audio_output_routes (id, name) VALUES (?, ?)").run("timer-route", "Timer speaker");
    database.connection.prepare(`INSERT INTO timer_definitions
      (id, label, duration_ms, icon_asset_id, start_audio_asset_id, end_audio_asset_id, browser_source, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run("timer-backup", "Backup timer", 30_000, "asset-follow", null, null, 1, "2026-07-15T04:00:00.000Z", "2026-07-15T04:00:00.000Z");
    database.connection.prepare("INSERT INTO timer_audio_routes (timer_id, route_id, position) VALUES (?, ?, ?)")
      .run("timer-backup", "timer-route", 0);
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const snapshot = repository.snapshot();

    repository.replace({ tables: snapshot.tables, assets: [seededAsset()] });
    expect(database.connection.prepare("SELECT label, browser_source FROM timer_definitions WHERE id = ?").get("timer-backup"))
      .toEqual({ label: "Backup timer", browser_source: 1 });
    expect(database.connection.prepare("SELECT route_id, position FROM timer_audio_routes WHERE timer_id = ?").all("timer-backup"))
      .toEqual([{ route_id: "timer-route", position: 0 }]);

    const missingAsset = structuredClone(snapshot.tables);
    for (const column of ["start_audio_asset_id", "end_audio_asset_id"] as const) {
      const incompatible = structuredClone(snapshot.tables);
      incompatible.timer_definitions![0]![column] = "asset-follow";
      expect(repository.validate({ appConfig: {}, ...snapshot, tables: incompatible })).toContain(
        `timer_definitions[0].${column} references incompatible asset_metadata "asset-follow".`
      );
    }
    const incompatibleIcon = structuredClone(snapshot.tables);
    incompatibleIcon.asset_metadata![0]!.media_type = "audio";
    expect(repository.validate({ appConfig: {}, ...snapshot, tables: incompatibleIcon })).toContain(
      'timer_definitions[0].icon_asset_id references incompatible asset_metadata "asset-follow".'
    );
    missingAsset.timer_definitions![0] = { ...missingAsset.timer_definitions![0]!, icon_asset_id: "missing-asset" };
    expect(repository.validate({ appConfig: {}, ...snapshot, tables: missingAsset })).toContain(
      'timer_definitions[0].icon_asset_id references missing asset_metadata "missing-asset".'
    );
    const missingRoute = structuredClone(snapshot.tables);
    missingRoute.timer_audio_routes![0] = { ...missingRoute.timer_audio_routes![0]!, route_id: "missing-route" };
    expect(repository.validate({ appConfig: {}, ...snapshot, tables: missingRoute })).toContain(
      'audio_output_routes does not contain route_id "missing-route" referenced by row 0.'
    );
  });

  it("replaces moderation policy with configuration rows and restores its prior row from a rollback point", () => {
    const repository = new SqliteConfigurationSnapshotRepository(database.connection);
    const restorePoint = repository.captureRestorePoint();
    const snapshot = repository.snapshot();
    const tables = structuredClone(snapshot.tables);
    tables.alert_moderation_settings = [{
      id: 1,
      rendered_max_length: 320,
      rendered_blocked_terms_json: '["rendered-blocked"]',
      rendered_strip_urls: 1,
      tts_max_length: 200,
      tts_blocked_terms_json: '["tts-blocked"]',
      tts_strip_urls: 0
    }];

    repository.replace({ tables, assets: [seededAsset()] });
    expect(database.connection.prepare(
      "SELECT rendered_max_length, rendered_blocked_terms_json, rendered_strip_urls, tts_max_length, tts_blocked_terms_json, tts_strip_urls FROM alert_moderation_settings"
    ).get()).toEqual({
      rendered_max_length: 320,
      rendered_blocked_terms_json: '["rendered-blocked"]',
      rendered_strip_urls: 1,
      tts_max_length: 200,
      tts_blocked_terms_json: '["tts-blocked"]',
      tts_strip_urls: 0
    });

    repository.restoreRestorePoint(restorePoint);
    expect(database.connection.prepare(
      "SELECT rendered_max_length, rendered_blocked_terms_json, rendered_strip_urls, tts_max_length, tts_blocked_terms_json, tts_strip_urls FROM alert_moderation_settings"
    ).get()).toEqual({
      rendered_max_length: 240,
      rendered_blocked_terms_json: "[]",
      rendered_strip_urls: 0,
      tts_max_length: 180,
      tts_blocked_terms_json: "[]",
      tts_strip_urls: 1
    });
  });
});

describe("backup parts", () => {
  type Tables = ConfigurationBackupArchive["configuration"]["tables"];
  let database: StreamJamsDatabase;
  let tables: Tables;

  beforeEach(async () => {
    database = createInMemoryStreamJamsDatabase();
    seed(database);
    await seedEveryTable(database);
    tables = new SqliteConfigurationSnapshotRepository(database.connection).snapshot().tables;
  });

  afterEach(() => database.close());

  it("lists every table and column of the migrated database, or says why it stays on this PC", () => {
    const excluded = [
      // Migrations and SQLite's own bookkeeping.
      "schema_migrations", "sqlite_sequence",
      // Accounts and keys. Restore clears them.
      "automation_grants", "overlay_keys", "timer_automation_credential", "twitch_accounts",
      // History, queues and live state.
      "alert_match_logs", "asset_retirements", "event_bus_consumer_cursors", "event_bus_consumer_outcomes", "event_bus_correlation_merges",
      "event_bus_delivery_failures", "event_bus_intake_log", "event_bus_journal", "event_logs", "playback_logs", "timer_run_recovery",
      "video_bus_admissions", "video_queue_state", "video_requests"
    ];
    const listed = backupParts.flatMap(part => part.tables);
    const migrated = database.connection.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => String(row.name));

    expect([...listed.map(table => table.name), ...excluded].sort()).toEqual(migrated.sort());
    for (const table of listed) {
      const columns = database.connection.prepare(`PRAGMA table_xinfo(${table.name})`).all().map(row => String(row.name));
      expect([...table.columns, ...Object.keys(table.localColumns ?? {})].sort(), table.name).toEqual(columns.sort());
    }
  });

  it("accepts an exported snapshot without changing the installed database", () => {
    const before = JSON.stringify(new SqliteConfigurationSnapshotRepository(database.connection).captureRestorePoint());

    expect(validateBackupTables(backupParts, tables)).toEqual([]);

    expect(JSON.stringify(new SqliteConfigurationSnapshotRepository(database.connection).captureRestorePoint())).toBe(before);
  });

  it("lists every fault of one row", () => {
    const timer = tables.timer_definitions![0]!;
    tables.timer_definitions!.push({ ...timer, label: "", start_audio_asset_id: "missing-sound", browser_source: 2 });

    expect(validateBackupTables(backupParts, tables)).toEqual(expect.arrayContaining([
      "timer_definitions[1] duplicates the unique key (id).",
      "timer_definitions[1].browser_source must be one of: 0, 1.",
      'timer_definitions[1].start_audio_asset_id references missing asset_metadata "missing-sound".'
    ]));
  });

  it("still checks the rest of a row that has an empty or unreadable value", () => {
    Object.assign(tables.alert_variants![0]!, { name: null, layout_json: "{", audio_asset_id: "missing-sound", enabled: 2 });

    expect(validateBackupTables(backupParts, tables)).toEqual(expect.arrayContaining([
      "alert_variants[0].name must not be empty.",
      "alert_variants[0].layout_json must contain valid JSON.",
      "alert_variants[0].enabled must be one of: 0, 1.",
      'alert_variants[0].audio_asset_id references missing asset_metadata "missing-sound".'
    ]));
  });

  it("lists every complaint of a module about one document", () => {
    const variant = tables.screen_effect_variants![0]!;
    variant.document_json = JSON.stringify({ ...JSON.parse(String(variant.document_json)), name: 5, outputs: null });

    const errors = validateBackupTables(backupParts, tables);

    expect(errors.filter(error => error.startsWith("screen_effect_variants[0].document_json failed domain validation: "))).toEqual([expect.stringMatching(/name: .*; outputs: /u)]);
  });

  it("never repeats text from unreadable JSON or provider settings", () => {
    tables.provider_registrations![0]!.non_secret_config_json = '{"host": planted-secret';
    tables.alert_rules![0]!.external_identity_json = "planted-secret";
    expect(validateBackupTables(backupParts, tables).join("\n")).not.toContain("planted-secret");

    tables.provider_registrations![0]!.non_secret_config_json = JSON.stringify({ host: "planted-secret", accessToken: "planted-secret" });
    const errors = validateBackupTables(backupParts, tables);
    expect(errors).toContain("provider_registrations[0].non_secret_config_json contains a forbidden secret field.");
    expect(errors.join("\n")).not.toContain("planted-secret");
  });

  it("keeps the rules that the schema does not hold", () => {
    const faults: readonly [(tables: Tables) => void, string][] = [
      [candidate => { candidate.alert_collections!.push({ id: "a", name: "\u00c9T\u00c9", enabled: 0 }, { id: "b", name: "\u00e9t\u00e9", enabled: 0 }); }, "alert_collections[2] duplicates another set name case-insensitively."],
      [candidate => { candidate.alert_collections![0]!.enabled = 0; }, "alert_collections must contain exactly one active alert set."],
      [candidate => { candidate.alert_variants!.push({ ...candidate.alert_variants![0]!, id: "other" }); }, "alert_variants[1] duplicates the unique key (rule_id, variant_order)."],
      [candidate => { candidate.alert_variants![0]!.conditions_json = "{}"; }, "alert_variants[0].conditions_json must be a list of conditions."],
      [candidate => { candidate.audio_output_routes![0]!.device_id = "device"; }, "audio_output_routes[0] must be unbound in a portable backup."],
      [candidate => { candidate.screen_effects![0]!.enabled = 1; }, "screen_effects[0] must be disabled in a portable backup."],
      [candidate => { candidate.screen_effect_set_memberships = []; }, "Every Screen Effect must belong to exactly one set."],
      [candidate => { candidate.screen_effect_audio_routes = []; }, "screen_effect_variants[0] audio route list does not match its document JSON."],
      [candidate => { candidate.event_bus_settings![0]!.id = null; }, "event_bus_settings[0].id must not be empty."],
      [candidate => { candidate.alert_set_metadata![0]!.landscape_enabled = { x: 1 }; }, "alert_set_metadata[0].landscape_enabled must be a string, number, or null."],
      [candidate => { candidate.surprise = []; }, 'Unknown backup table "surprise".'],
      [candidate => { delete candidate.alert_rules; }, 'Required backup table "alert_rules" is missing.'],
      [candidate => { delete candidate.data_pins; }, "Data Overlays backup tables are incomplete."]
    ];
    for (const [damage, blocker] of faults) {
      const candidate = structuredClone(tables);
      damage(candidate);
      expect(validateBackupTables(backupParts, candidate), blocker).toContain(blocker);
    }
  });

  it("exports a Screen Effect whose image was replaced by a GIF", () => {
    tables.timer_definitions![0]!.icon_asset_id = null;
    tables.data_canvases = [];
    tables.data_element_refs = [];
    Object.assign(tables.asset_metadata![0]!, { media_type: "gif", mime_type: "image/gif" });

    expect(validateBackupTables(backupParts, tables)).toEqual([]);
  });

  it("exports Screen Effect sets whose names differ only by the case of an accented letter", async () => {
    const sets = new SqliteEffectSetRepository(database.connection, new SqliteEffectRepository(database.connection));
    await sets.create({ id: "set-upper", name: "\u00c9T\u00c9" });
    await sets.create({ id: "set-lower", name: "\u00e9t\u00e9" });

    expect(validateBackupTables(backupParts, new SqliteConfigurationSnapshotRepository(database.connection).snapshot().tables)).toEqual([]);
  });

  it("refuses every damaged archive that the hand-written checks refuse", { timeout: 120_000 }, () => {
    const current = new SqliteConfigurationSnapshotRepository(database.connection);
    const missed: string[] = [];
    let refused = 0;
    const compare = (name: string, damage: (candidate: Tables) => void) => {
      const candidate = structuredClone(tables);
      damage(candidate);
      if (current.validate({ appConfig: {}, tables: candidate, providerReconnectMetadata: [], overlayOutputs: [] }).length === 0) return;
      refused += 1;
      if (validateBackupTables(backupParts, candidate).length === 0) missed.push(name);
    };
    for (const [table, rows] of Object.entries(tables)) {
      compare(`${table} removed`, candidate => { delete candidate[table]; });
      compare(`${table} emptied`, candidate => { candidate[table] = []; });
      compare(`${table} first row repeated`, candidate => { candidate[table]!.push({ ...candidate[table]![0]! }); });
      for (const [column, value] of Object.entries(rows[0]!)) {
        compare(`${table}.${column} removed`, candidate => { delete candidate[table]![0]![column]; });
        for (const broken of [null, "missing-id", -1, String(value)]) {
          if (broken !== value) compare(`${table}.${column} = ${JSON.stringify(broken)}`, candidate => { candidate[table]![0]![column] = broken; });
        }
      }
    }

    expect(refused).toBeGreaterThan(400);
    expect(missed).toEqual([]);
  });
});

function seed(database: StreamJamsDatabase): void {
  const db = database.connection;
  db.prepare("INSERT INTO overlay_module_config VALUES (?, ?, ?, ?)").run("alerts", 1, "{}", "2026-07-15T04:00:00.000Z");
  db.prepare("INSERT INTO alert_collections VALUES (?, ?, ?)").run("set-default", "Everyday", 1);
  db.prepare("INSERT INTO alert_rules (id, name, event_type, enabled, cooldown_seconds, priority) VALUES (?, ?, ?, ?, ?, ?)").run("alert-follow", "Follow", "follow", 1, 0, 0);
  db.prepare("INSERT INTO alert_rule_collections VALUES (?, ?)").run("alert-follow", "set-default");
  db.prepare("INSERT INTO alert_rule_conditions VALUES (?, ?, ?, ?, ?)").run("alert-follow", 0, "actor.id", "equals", '"actor-1"');
  db.prepare("INSERT INTO asset_metadata VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run("asset-follow", "follow.png", "image", "image/png", 8, `sha256:${"a".repeat(64)}`, "image/asset-follow.png", null);
  db.prepare("INSERT INTO alert_variants (id, rule_id, name, enabled, weight, visual_asset_id, audio_asset_id, text_template, tts_config_json, duration_ms, layout_json, conditions_json, priority) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run("variant-follow", "alert-follow", "Default", 1, 1, "asset-follow", null, "Thanks", null, 5000, '{"x":0,"y":0,"width":100,"height":100,"zIndex":0}', "[]", 0);
  db.prepare("INSERT INTO alert_set_metadata VALUES (?, ?, ?)").run("set-default", 0, "complete");
  db.prepare("INSERT INTO alert_rule_management_metadata VALUES (?, ?, ?, ?)").run("alert-follow", "twitch", "ready", '["landscape"]');
  db.prepare("INSERT INTO asset_library_metadata VALUES (?, ?, ?, ?, ?)").run("asset-follow", "Follow", '["seasonal"]', "2026-07-15T04:00:00.000Z", "2026-07-15T04:00:00.000Z");
  db.prepare("INSERT INTO alert_editor_documents VALUES (?, ?, ?)").run("alert-follow", JSON.stringify(editorDocument()), "2026-07-15T04:00:00.000Z");
  db.prepare("INSERT INTO provider_registrations VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run("provider-twitch", "Twitch", "twitch", "event-source", "{}", '{"namespace":"provider","name":"token"}', 1, "connected", "active", "2026-07-15T04:00:00.000Z", '{"cause":"oauth"}', "[]", null, "2026-07-15T04:00:00.000Z", "2026-07-15T04:00:00.000Z");
  db.prepare("INSERT INTO overlay_keys (id, overlay_id, module_id, purpose, scope, key_hash, created_at, revoked_at, route_key_secret_ref_json, target_profile_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run("key-live", "default", "alerts", "live", "module", "route-hash", "2026-07-15T04:00:00.000Z", null, '{"namespace":"overlay-route-key","name":"key-live"}', "landscape");
}

/** At least one row in every portable table. */
async function seedEveryTable(database: StreamJamsDatabase): Promise<void> {
  seedData(database);
  const template = { ...bundledDataTemplates[0]!, id: "saved-template", name: "Saved", origin: "user" };
  database.connection.prepare("INSERT INTO data_templates VALUES (?,?,?)").run(template.id,"saved",JSON.stringify(template));
  database.connection.prepare("INSERT INTO audio_output_routes (id, name, device_id, device_label) VALUES (?, ?, ?, ?)")
    .run("route-a", "Private", "local-endpoint", "Local headset");
  database.connection.prepare(`INSERT INTO timer_definitions
    (id, label, duration_ms, icon_asset_id, start_audio_asset_id, end_audio_asset_id, browser_source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run("timer-mapping", "Mapping timer", 60_000, "asset-follow", null, null, 1, "2026-07-15T04:00:00.000Z", "2026-07-15T04:00:00.000Z");
  database.connection.prepare("INSERT INTO timer_audio_routes (timer_id, route_id, position) VALUES (?, ?, ?)")
    .run("timer-mapping", "route-a", 0);
  const effectDraft = createScreenEffectDocument({
    id: "effect-mapping",
    name: "Mapping effect",
    defaultVariantId: "variant-mapping"
  });
  await new SqliteEffectRepository(database.connection).save({
    ...effectDraft,
    bindings: [{
      id: "binding-mapping",
      selector: { match: { kind: "twitch-reward", broadcasterId: "broadcaster-mapping", rewardId: "reward-mapping" }, sources: "any", conditions: [] }
    }],
    variants: [{
      ...effectDraft.variants[0]!,
      visual: {
        mediaType: "image",
        assetId: "asset-follow",
        layout: { x: 0, y: 0, width: 1920, height: 1080, zIndex: 0 }
      },
      outputs: { browserSource: false, deviceRouteIds: ["route-a"] }
    }]
  });
}

function editorDocument() {
  return { schemaVersion: 1,
    id: "alert-follow",
    setId: "set-default",
    providerKind: "twitch",
    eventType: "follow",
    kind: "default",
    parentAlertId: null,
    name: "Follow",
    enabled: true,
    conditions: [],
    variantConditions: [],
    weight: 1,
    priority: null,
    rulePriority: 0,
    cooldownSeconds: 0,
    durationMs: 5_000,
    outputs: { browserSource: true, deviceRouteIds: [] },
    layers: [{
      id: "layer-text",
      name: "Message",
      type: "text",
      visible: true,
      order: 0,
      template: "Thanks",
      textStyle: structuredClone(compatibilityAlertTextStyle),
      boxStyle: structuredClone(compatibilityAlertTextBoxStyle),
      animation: {
        mode: "preset",
        entrance: "fade",
        exit: "fade",
        durationMs: 300,
        delayMs: 0,
        easing: "ease-out"
      }
    }],
    targetProfiles: [
      {
        id: "landscape",
        enabled: true,
        reviewState: "ready",
        layerLayouts: [{ layerId: "layer-text", x: 0, y: 0, width: 100, height: 100, zIndex: 0 }]
      },
      {
        id: "vertical",
        enabled: false,
        reviewState: "needs-review",
        layerLayouts: [{ layerId: "layer-text", x: 0, y: 0, width: 100, height: 100, zIndex: 0 }]
      }
    ],
    samplePayloads: [{ id: "normal", label: "Normal", kind: "built-in", payload: { userName: "James" } }]
  };
}

function styledEditorDocument() {
  const document = editorDocument();
  return {
    ...document,
    layers: [
      ...document.layers.map((layer) => layer.type === "text" ? {
        ...layer,
        textStyle: {
          fontPreset: "serif" as const,
          fontSizePx: 64,
          fontWeight: 700 as const,
          lineHeight: 1.3,
          horizontalAlign: "left" as const,
          verticalAlign: "bottom" as const,
          color: "#FFCC00BF" as const,
          shadow: { offsetX: -4, offsetY: 6, blur: 12, color: "#00000080" as const }
        },
        boxStyle: {
          backgroundColor: "#102030BF" as const,
          paddingPx: 24,
          cornerRadiusPx: 18,
          shadow: { offsetX: 4, offsetY: 8, blur: 20, color: "#ABCDEF66" as const }
        }
      } : layer),
      {
        id: "layer-shape",
        name: "Badge",
        type: "shape" as const,
        visible: true,
        order: 1,
        fill: "#336699CC",
        animation: document.layers[0]!.animation
      }
    ],
    targetProfiles: document.targetProfiles.map((profile) => ({
      ...profile,
      layerLayouts: [
        ...profile.layerLayouts,
        { layerId: "layer-shape", x: 100, y: 200, width: 400, height: 120, zIndex: 1 }
      ]
    }))
  };
}

function seededAsset() {
  return {
    id: "asset-follow",
    originalFileName: "follow.png",
    mediaType: "image" as const,
    mimeType: "image/png",
    sizeBytes: 8,
    checksum: `sha256:${"a".repeat(64)}`,
    storagePath: "image/asset-follow.png",
    durationMs: null
  };
}
