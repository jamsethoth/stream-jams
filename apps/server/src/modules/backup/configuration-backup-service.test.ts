import { createHash } from "node:crypto";
import {
  appConfigSchema,
  timersOverlayModuleDefinition,
  upgradeTimersConfig,
  createDefaultVideosModuleConfig,
  configurationBackupLimits,
  dataOverlayBackupTables,
  DataOverlayService,
  type AlertEditorDocument,
  type AlertRule,
  type AppConfig,
  type AppConfigUpdate,
  type AssetRecord,
  type ModerationSettings
} from "@stream-jams/core";
import { describe, expect, it, vi } from "vitest";
import { createInMemoryStreamJamsDatabase, currentSchemaVersion, type StreamJamsDatabase } from "../db/database.js";
import { SqliteAlertRepository } from "../alerts/sqlite-alert-repository.js";
import { SqliteAlertEditorDocumentRepository } from "../alerts/sqlite-alert-editor-document-repository.js";
import { SqliteAudioOutputRouteRepository } from "../audio/sqlite-audio-output-route-repository.js";
import { SqliteModerationSettingsRepository } from "../moderation/sqlite-moderation-settings-repository.js";
import { SqliteTimerDefinitionRepository } from "../timers/sqlite-timer-definition-repository.js";
import {
  ConfigurationBackupService,
  ConfigurationRestoreBlockedError,
  type ConfigurationBackupServiceOptions,
  type ConfigurationSnapshotRepository
} from "./configuration-backup-service.js";
import { SqliteConfigurationSnapshotRepository } from "./sqlite-configuration-snapshot-repository.js";
import { RuntimeMaintenanceGate, RuntimeMaintenanceUnavailableError } from "./runtime-maintenance-gate.js";
import { SqliteDataOverlayRepository } from "../data-overlays/sqlite-data-overlay-repository.js";

const pngBytes = Buffer.from("89504e470d0a1a0a", "hex");
const appConfig: AppConfig = {
  desktop: { closeToTray: true, gpuAcceleration: true },
  server: { host: "127.0.0.1", port: 39187 },
  storage: { dataDirectory: "C:/source/data", assetDirectory: "C:/source/assets" },
  logging: { level: "INFO", rollover: "hourly", retentionHours: 336 },
  playback: { paused: true, muted: true, doNotDisturb: true }
};
const asset: AssetRecord = {
  id: "asset-follow",
  originalFileName: "follow.png",
  mediaType: "image",
  mimeType: "image/png",
  sizeBytes: pngBytes.length,
  checksum: checksum(pngBytes),
  storagePath: "image/asset-follow.png",
  durationMs: null
};

describe("ConfigurationBackupService", () => {
  it("blocks schema-47 missing data tables and preserves exact enabled data after a post-replacement failure", async () => {
    let fail = true;
    const target = createRealService({ reloadRuntimeConfiguration: () => { if (fail) { fail = false; throw new Error("reload failed"); } } });
    try {
      const repository = new SqliteDataOverlayRepository(target.database);
      const data = new DataOverlayService(repository, { generateId: () => "data-value", now: () => "2026-10-08T00:00:00.000Z" });
      data.createValue({ name: "Score", kind: "integer", resetDefault: 5, resetGroupId: null });
      data.commandValue("data-value", { action: "add", amount: 23 });
      repository.mutate(state => { state.canvases.push({ id: "canvas", name: "Enabled", enabled: true, order: 0, targetProfileId: "landscape", outputs: { browser: true, desktop: true }, elements: [] }); });
      const before = repository.read();
      const archive = await target.service.exportArchive();
      const incomplete = structuredClone(archive);
      dataOverlayBackupTables.forEach(name => { incomplete.manifest.configurationRecordCount -= incomplete.configuration.tables[name]?.length ?? 0; delete incomplete.configuration.tables[name]; });
      incomplete.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(incomplete.configuration);
      const invalid = await target.service.preflight(incomplete);
      expect(invalid.state).toBe("invalid");
      expect(invalid.blockers).toEqual(expect.arrayContaining([expect.objectContaining({ summary: "Backup Data Overlays configuration is missing" })]));
      const preflight = await target.service.preflight(archive);
      expect(preflight.state).toBe("valid");
      expect(preflight.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ summary: "Data Overlay canvases will be restored disabled" })]));
      await expect(target.service.restore({ archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true })).rejects.toBeInstanceOf(ConfigurationRestoreBlockedError);
      expect(repository.read()).toEqual(before);
    } finally { target.database.close(); }
  });

  it("discloses and removes surface-only retired metadata, omits recognized legacy profileless outputs, and blocks malformed ordinary metadata", async () => {
    const source = createRealService(); const generated: unknown[] = [];
    const target = createRealService({ regenerateOutput: async (output, origin) => { generated.push(output); return { label: "ordinary", url: `${origin}/ordinary` }; } });
    try {
      const archive = await source.service.exportArchive(); archive.manifest.schemaVersion = 45;
      archive.configuration.tables.overlay_surfaces = [{ id: "unified-browser:default", kind: "unified-browser", configuration_json: JSON.stringify({ id: "unified-browser:default", kind: "unified-browser", overlayId: "default", layers: [] }), updated_at: "2026-10-11T00:00:00Z" }];
      archive.configuration.overlayOutputs = [];
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      const surfaceOnly = await target.service.preflight(archive);
      expect(surfaceOnly.state).toBe("valid");
      expect(surfaceOnly.warnings.some(warning => /retired/iu.test(warning.summary))).toBe(true);
      archive.configuration.overlayOutputs = [
        { overlayId: "default", scope: "module", moduleId: "music", purpose: "live", targetProfileId: null },
        { overlayId: "default", scope: "module", moduleId: "music", purpose: "live", targetProfileId: "vertical" },
        { overlayId: "default", scope: "module", moduleId: "music", purpose: "test", targetProfileId: "landscape" },
        { overlayId: "default", scope: "unified", moduleId: null, purpose: "live", targetProfileId: null }
      ];
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      for (let repeat = 0; repeat < 2; repeat++) {
        const preflight = await target.service.preflight(archive);
        expect(preflight.state).toBe("valid");
        expect(preflight.warnings.some(warning => /profileless/iu.test(warning.summary + warning.cause))).toBe(true);
        await target.service.restore({ archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true });
        expect(target.database.connection.prepare("SELECT * FROM overlay_surfaces WHERE kind='unified-browser'").all()).toEqual([]);
      }
      expect(generated).toEqual([archive.configuration.overlayOutputs[1], archive.configuration.overlayOutputs[1]]);
      archive.manifest.schemaVersion = 46;
      archive.configuration.overlayOutputs = [{ overlayId: "default", scope: "module", moduleId: "videos", purpose: "live", targetProfileId: "vertical" }];
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      expect((await target.service.preflight(archive)).state).toBe("invalid");
    } finally { source.database.close(); target.database.close(); }
  });
  it("normalizes legacy Videos before typed preflight and repeated restore, rejects invalid geometry without mutation", async () => {
    const source = createRealService(); const target = createRealService();
    try {
      source.database.connection.prepare("INSERT INTO overlay_module_config VALUES ('videos', 1, ?, '2026-10-11T00:00:00.000Z')").run(JSON.stringify(createDefaultVideosModuleConfig()));
      const archive = await source.service.exportArchive(); archive.manifest.schemaVersion = 43;
      const row = archive.configuration.tables.overlay_module_config!.find(row => row.module_id === "videos")!;
      row.config_json = JSON.stringify({ ...createDefaultVideosModuleConfig(), gapSeconds: 9, rewardMappings: [{ rewardId: "old-test-reward", purpose: "test" }], layout: { x: 1440, y: 40, width: 400, height: 300 } });
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      const before = target.snapshotRepository.captureRestorePoint();
      expect((await target.service.preflight(archive)).state).toBe("valid"); expect(target.snapshotRepository.captureRestorePoint()).toEqual(before);
      expect((await target.service.preflight(archive)).warnings).toContainEqual(expect.objectContaining({ summary: "Videos reward mappings will use the ordinary queue" }));
      const expected = { ...createDefaultVideosModuleConfig(), gapSeconds: 9, rewardMappings: [{ rewardId: "old-test-reward", reviewRequired: true }], layout: { schemaVersion: 2, content: { width: 400, height: 300 }, desktopPlacement: { x: 1440, y: 40, scale: 1 } } };
      const saved = () => JSON.parse(String(target.database.connection.prepare("SELECT config_json FROM overlay_module_config WHERE module_id='videos'").get()?.config_json));
      for (let repetition = 0; repetition < 2; repetition++) {
        const preflight = await target.service.preflight(archive);
        await target.service.restore({ archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true }); expect(saved()).toEqual(expected);
      }
      const current = await target.service.exportArchive();
      expect(current.manifest.schemaVersion).toBe(48); expect(JSON.stringify(current)).not.toMatch(/video_bus_admissions|video_requests|video_queue_state/u);
      await target.service.restore({ archive: current, archiveId: (await target.service.preflight(current)).archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true }); expect(saved()).toEqual(expected);
      const invalid = structuredClone(archive);
      invalid.configuration.tables.overlay_module_config![0]!.config_json = JSON.stringify({ ...expected, layout: { ...expected.layout, desktopPlacement: { x: 1800, y: 0, scale: 1 } } });
      const unchanged = target.snapshotRepository.captureRestorePoint();
      expect((await target.service.preflight(invalid)).blockers.some(error => error.summary.includes("checksum"))).toBe(true);
      invalid.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(invalid.configuration);
      const preflight = await target.service.preflight(invalid);
      expect(preflight.state).toBe("invalid"); expect(preflight.blockers.some(error => error.cause?.includes("Videos"))).toBe(true);
      await expect(target.service.restore({ archive: invalid, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true })).rejects.toThrow();
      expect(target.snapshotRepository.captureRestorePoint()).toEqual(unchanged);
    } finally { source.database.close(); target.database.close(); }
  });
  it.each(["original", "pinned12", "narrow-horizontal"])("preflights and round-trips legacy Timer appearance (%s), blocks invalid geometry and verifies original checksums", async kind => {
    const source = createRealService(); const target = createRealService();
    try {
      const legacy = { profiles: { landscape: kind === "original"
        ? { layout: { x: 1320, y: 780, width: 600, height: 300, zIndex: 2 }, orientation: "horizontal", maxVisible: 3 }
        : kind === "pinned12"
        ? { layout: { x: 64, y: 720, width: 640, height: 280, zIndex: 0 }, orientation: "vertical", maxVisible: 12 }
        : { layout: { x: 1319, y: 779, width: 601, height: 301, zIndex: 2 }, orientation: "horizontal", maxVisible: 12 },
        vertical: { layout: { x: 48, y: 1320, width: 984, height: 480, zIndex: 0 }, orientation: "vertical", maxVisible: kind === "original" ? 4 : 12 } } };
      source.database.connection.prepare("INSERT INTO overlay_module_config VALUES ('timers', 1, ?, '2026-10-11T00:00:00.000Z')").run(JSON.stringify(timersOverlayModuleDefinition.defaultConfig));
      const archive = await source.service.exportArchive(); archive.manifest.schemaVersion = currentSchemaVersion - 1;
      const row = archive.configuration.tables.overlay_module_config!.find(row => row.module_id === "timers")!;
      row.config_json = JSON.stringify(legacy);
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      const expected = upgradeTimersConfig(legacy);
      const before = target.snapshotRepository.captureRestorePoint();
      expect((await target.service.preflight(archive)).state).toBe("valid");
      expect(target.snapshotRepository.captureRestorePoint()).toEqual(before);
      await target.service.restore({ archive, archiveId: (await target.service.preflight(archive)).archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true });
      const config = () => JSON.parse(String(target.database.connection.prepare("SELECT config_json FROM overlay_module_config WHERE module_id='timers'").get()?.config_json));
      expect(config()).toEqual(expected);
      const exported = await target.service.exportArchive();
      expect(JSON.stringify(exported)).not.toContain("timer_run_recovery");
      await target.service.restore({ archive: exported, archiveId: (await target.service.preflight(exported)).archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true }); expect(config()).toEqual(expected);
      await target.service.restore({ archive, archiveId: (await target.service.preflight(archive)).archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true }); expect(config()).toEqual(expected);
      const invalid = structuredClone(archive); invalid.configuration.tables.overlay_module_config![0]!.config_json = JSON.stringify({ schemaVersion: 2, profiles: {} });
      const unchanged = target.snapshotRepository.captureRestorePoint();
      expect((await target.service.preflight(invalid)).blockers.some(error => error.summary.includes("checksum"))).toBe(true);
      invalid.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(invalid.configuration);
      expect((await target.service.preflight(invalid)).state).toBe("invalid");
      expect(target.snapshotRepository.captureRestorePoint()).toEqual(unchanged);
      if (kind !== "original") {
        const customized = structuredClone(exported);
        const row = customized.configuration.tables.overlay_module_config!.find(row => row.module_id === "timers")!;
        row.config_json = JSON.stringify({ ...expected, profiles: { ...expected.profiles, landscape: { ...expected.profiles.landscape, appearance: { ...expected.profiles.landscape.appearance, borderColor: "#123456" } } } });
        customized.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(customized.configuration);
        const preflight = await target.service.preflight(customized);
        expect(preflight.state).toBe("invalid");
        await expect(target.service.restore({ archive: customized, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true })).rejects.toThrow();
        expect(target.snapshotRepository.captureRestorePoint()).toEqual(unchanged);
      }
    } finally { source.database.close(); target.database.close(); }
  });
  it("identifies local device bindings as excluded from portable backups", async () => {
    const { service } = createService();

    const summary = await service.summary();

    expect(summary.secretExclusions).toEqual(expect.arrayContaining([
      expect.stringMatching(/local audio device IDs and labels/i)
    ]));
  });

  it("round-trips route identities and assignments while naming every route requiring rebinding", async () => {
    const source = createRealService();
    const target = createRealService();
    try {
      await seedRoutedAlerts(source.database);
      const archive = await source.service.exportArchive();
      const preflight = await target.service.preflight(archive);

      expect(preflight.state).toBe("valid");
      expect(archive.configuration.tables.audio_output_routes).toEqual([
        { id: "route-headphones", name: "Headphones", device_id: null, device_label: null, auto_follow_device_name: 0 },
        { id: "route-stream", name: "Stream mix", device_id: null, device_label: null, auto_follow_device_name: 0 }
      ]);
      expect(JSON.stringify(archive)).not.toMatch(/source-endpoint|Source headset|Source mixer/);
      const rebindWarnings = ["Headphones", "Stream mix"].map((name) => expect.objectContaining({
        summary: expect.stringContaining(name),
        nextStep: expect.stringMatching(/bind/i),
        correction: { label: "Open Audio outputs", route: "/manage/settings#audio-outputs" }
      }));
      expect(preflight.warnings).toEqual(expect.arrayContaining(rebindWarnings));

      const result = await target.service.restore({
        archive,
        archiveId: preflight.archiveId!,
        confirmation: "RESTORE",
        regenerateRouteKeys: true
      });

      expect(result.warnings).toEqual(expect.arrayContaining(rebindWarnings));
      expect(new SqliteAudioOutputRouteRepository(target.database.connection).list()).toEqual([
        { id: "route-headphones", name: "Headphones", deviceId: null, deviceLabel: null, autoFollowDeviceName: false },
        { id: "route-stream", name: "Stream mix", deviceId: null, deviceLabel: null, autoFollowDeviceName: false }
      ]);
      const documents = new SqliteAlertEditorDocumentRepository(target.database.connection);
      await expect(documents.find("rule-routed")).resolves.toMatchObject({
        outputs: { browserSource: false, deviceRouteIds: ["route-headphones"] }
      });
      await expect(documents.find("rule-routed-default")).resolves.toMatchObject({
        outputs: { browserSource: true, deviceRouteIds: ["route-stream", "route-headphones"] }
      });
      expect(new SqliteAudioOutputRouteRepository(source.database.connection).findById("route-headphones"))
        .toMatchObject({ deviceId: "source-endpoint-headphones", deviceLabel: "Source headset" });
    } finally {
      source.database.close();
      target.database.close();
    }
  });

  it("rejects orphaned route assignments in preflight before changing the target database", async () => {
    const source = createRealService();
    const target = createRealService();
    try {
      await seedRoutedAlerts(source.database);
      const archive = await source.service.exportArchive();
      archive.configuration.tables.audio_output_routes = [];
      archive.manifest.configurationRecordCount -= 2;
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      const previous = target.snapshotRepository.captureRestorePoint();

      const preflight = await target.service.preflight(archive);

      expect(preflight.state).toBe("invalid");
      expect(preflight.blockers).toEqual(expect.arrayContaining([
        expect.objectContaining({ cause: expect.stringMatching(/missing audio route/i), nextStep: expect.stringMatching(/export/i) })
      ]));
      await expect(target.service.restore({
        archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true
      })).rejects.toMatchObject({ code: "RESTORE_PREFLIGHT_REQUIRED" });
      expect(target.snapshotRepository.captureRestorePoint()).toEqual(previous);
    } finally {
      source.database.close();
      target.database.close();
    }
  });

  it.each([19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46])("accepts a schema-%i backup and upgrades supported legacy configuration", async (schemaVersion) => {
    const target = createRealService();
    try {
      const archive = await target.service.exportArchive();
      archive.manifest.schemaVersion = schemaVersion;
      for (const tableName of [
        ...dataOverlayBackupTables,
        "data_templates",
        ...(schemaVersion < 23 ? ["screen_effect_sets", "screen_effect_set_memberships"] : []),
        ...(schemaVersion < 22 ? [
        "screen_effects",
        "screen_effect_variants",
        "screen_effect_bindings",
        "screen_effect_audio_routes",
        "module_playback_settings"
        ] : []),
        ...(schemaVersion < 28 ? ["timer_definitions", "timer_audio_routes"] : [])
      ]) {
        archive.manifest.configurationRecordCount -= archive.configuration.tables[tableName]?.length ?? 0;
        delete archive.configuration.tables[tableName];
      }
      if (schemaVersion === 19) {
        archive.manifest.configurationRecordCount -= archive.configuration.tables.overlay_surfaces?.length ?? 0;
        delete archive.configuration.tables.overlay_surfaces;
      }
      if (schemaVersion < 38) {
        archive.manifest.configurationRecordCount -= archive.configuration.tables.event_bus_settings?.length ?? 0;
        delete archive.configuration.tables.event_bus_settings;
      }
      if (schemaVersion < 37) {
        archive.configuration.tables.alert_rules = (archive.configuration.tables.alert_rules ?? []).map((row) => {
          const legacy = { ...row };
          delete legacy.external_identity_json;
          return legacy;
        });
      }
      if (schemaVersion < 27) {
        archive.configuration.tables.alert_set_metadata = (archive.configuration.tables.alert_set_metadata ?? []).map((row) => ({
          ...row,
          landscape_enabled: 1,
          landscape_review_state: "ready",
          vertical_enabled: 0,
          vertical_review_state: "needs-review"
        }));
      }
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      const preflight = await target.service.preflight(archive);
      expect(preflight.state).toBe("valid");
      await target.service.restore({ archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true });
      const snapshot = target.snapshotRepository.snapshot();
      expect(JSON.parse(String(snapshot.tables.overlay_surfaces?.[0]?.configuration_json))).toMatchObject({ enabled: false, displayId: null });
    } finally { target.database.close(); }
  });

  it.each([33, 34])("rejects schema-%i backups from the unreleased Data candidate", async (schemaVersion) => {
    const target = createRealService();
    try {
      const archive = await target.service.exportArchive();
      archive.manifest.schemaVersion = schemaVersion;
      const preflight = await target.service.preflight(archive);
      expect(preflight.state).toBe("invalid");
      expect(preflight.blockers).toEqual(expect.arrayContaining([expect.objectContaining({ summary: "Backup schema is not supported" })]));
    } finally { target.database.close(); }
  });

  it("requires templates for schema48, accepts schema47 without them and restores an empty user catalog", async () => {
    const target = createRealService();
    try {
      const archive = await target.service.exportArchive();
      expect(archive.manifest.schemaVersion).toBe(48);
      delete archive.configuration.tables.data_templates;
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      const missing = await target.service.preflight(archive);
      expect(missing.state).toBe("invalid");
      expect(missing.blockers).toEqual(expect.arrayContaining([expect.objectContaining({summary:"Backup Data templates configuration is missing"})]));
      archive.manifest.schemaVersion = 47;
      const old = await target.service.preflight(archive); expect(old.state).toBe("valid");
      await target.service.restore({archive,archiveId:old.archiveId!,confirmation:"RESTORE",regenerateRouteKeys:true});
      expect(target.snapshotRepository.snapshot().tables.data_templates).toEqual([]);
    } finally { target.database.close(); }
  });

  it("round-trips the event bus replay age and rejects one out of range", async () => {
    const target = createRealService();
    try {
      target.database.connection.prepare("UPDATE event_bus_settings SET replay_age_seconds = 600").run();
      const archive = await target.service.exportArchive();
      expect(archive.configuration.tables.event_bus_settings).toEqual([expect.objectContaining({ id: 1, replay_age_seconds: 600 })]);
      target.database.connection.prepare("UPDATE event_bus_settings SET replay_age_seconds = 30").run();
      const preflight = await target.service.preflight(archive);
      expect(preflight.state).toBe("valid");
      await target.service.restore({ archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true });
      expect(target.database.connection.prepare("SELECT replay_age_seconds FROM event_bus_settings").all()).toEqual([{ replay_age_seconds: 600 }]);

      const invalid = await target.service.exportArchive();
      invalid.configuration.tables.event_bus_settings = [{ ...invalid.configuration.tables.event_bus_settings![0]!, replay_age_seconds: 1_801 }];
      invalid.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(invalid.configuration);
      expect((await target.service.preflight(invalid)).state).not.toBe("valid");
    } finally { target.database.close(); }
  });

  it("restores the default replay age from a backup made before the setting existed", async () => {
    const target = createRealService();
    try {
      const archive = await target.service.exportArchive();
      archive.manifest.schemaVersion = 37;
      archive.manifest.configurationRecordCount -= archive.configuration.tables.event_bus_settings?.length ?? 0;
      delete archive.configuration.tables.event_bus_settings;
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      target.database.connection.prepare("UPDATE event_bus_settings SET replay_age_seconds = 30").run();
      const preflight = await target.service.preflight(archive);
      expect(preflight.state).toBe("valid");
      await target.service.restore({ archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true });
      expect(target.database.connection.prepare("SELECT replay_age_seconds FROM event_bus_settings").all()).toEqual([{ replay_age_seconds: 120 }]);
    } finally { target.database.close(); }
  });

  it("round-trips external alert identities and rejects an identity on a canonical rule", async () => {
    const target = createRealService();
    try {
      const rules = new SqliteAlertRepository(target.database.connection);
      const identity = { providerKind: "streamerbot" as const, sourceKey: "General", eventType: "Custom" };
      await rules.saveRule({
        id: "alert-external", name: "Custom", eventType: "external_event", externalIdentity: identity, enabled: true,
        collectionIds: ["set-default"], conditions: [], cooldownSeconds: 0, priority: 0,
        variants: [{ id: "variant-external", name: "Default", enabled: true, weight: 1, visualAssetId: null, audioAssetId: null,
          textTemplate: "{summary}", ttsConfig: null, durationMs: 1000, layout: { x: 0, y: 0, width: 10, height: 10, zIndex: 1 } }]
      });
      const archive = await target.service.exportArchive();
      expect(archive.configuration.tables.alert_rules).toEqual([expect.objectContaining({ external_identity_json: JSON.stringify(identity) })]);
      const preflight = await target.service.preflight(archive);
      expect(preflight.state).toBe("valid");
      await target.service.restore({ archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true });
      await expect(rules.findRuleById("alert-external")).resolves.toMatchObject({ eventType: "external_event", externalIdentity: identity });

      const invalid = await target.service.exportArchive();
      invalid.configuration.tables.alert_rules = invalid.configuration.tables.alert_rules!.map((row) => ({ ...row, event_type: "follow" }));
      invalid.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(invalid.configuration);
      expect((await target.service.preflight(invalid)).state).not.toBe("valid");
    } finally { target.database.close(); }
  });

  it("restores schema-35 timer rules as trigger selectors", async () => {
    const target = createRealService();
    try {
      const timers = new SqliteTimerDefinitionRepository(target.database.connection);
      timers.save({
        id: "timer-legacy", label: "Legacy", durationMs: 10000, iconAssetId: null, startAudioAssetId: null, endAudioAssetId: null,
        outputs: { browserSource: false, deviceRouteIds: [] }, createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z", eventRules: []
      });
      const archive = await target.service.exportArchive();
      archive.manifest.schemaVersion = 35;
      archive.configuration.tables.timer_definitions = archive.configuration.tables.timer_definitions!.map((row) => ({
        ...row,
        event_rules_json: JSON.stringify([{ enabled: true, ingestProvider: "twitch", eventType: "cheer", rewardId: null, tier: null, action: "increment", amountMs: 30000, quantityUnit: 100, inactiveBehavior: "ignore" }])
      }));
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      const preflight = await target.service.preflight(archive);
      expect(preflight.state).toBe("valid");
      await target.service.restore({ archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true });
      expect(timers.findById("timer-legacy")?.eventRules).toEqual([{
        enabled: true,
        selector: { match: { kind: "canonical", type: "cheer" }, sources: ["twitch"], conditions: [] },
        action: "increment",
        amountMs: 30000,
        quantityUnit: 100,
        inactiveBehavior: "ignore"
      }]);
    } finally { target.database.close(); }
  });

  it.each([32, 38])("drops retired Video shoutout settings and outputs from schema-%i backups", async (schemaVersion) => {
    const target = createRealService();
    try {
      const archive = await target.service.exportArchive();
      archive.manifest.schemaVersion = schemaVersion;
      const moduleConfig = archive.configuration.tables.overlay_module_config ?? [];
      archive.configuration.tables.overlay_module_config = [...moduleConfig, { module_id: "video-shoutout", enabled: 1, config_json: "{}", updated_at: new Date(0).toISOString() }];
      archive.configuration.overlayOutputs = [...archive.configuration.overlayOutputs, { overlayId: "shoutout", scope: "module", moduleId: "video-shoutout", purpose: "live", targetProfileId: null }];
      archive.manifest.configurationRecordCount += 1;
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      const preflight = await target.service.preflight(archive);
      expect(preflight.state).toBe("valid");
      await target.service.restore({ archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true });
      const snapshot = target.snapshotRepository.snapshot();
      expect(snapshot.tables.overlay_module_config?.map(row => row.module_id)).not.toContain("video-shoutout");
      expect(snapshot.overlayOutputs.map(output => output.moduleId)).not.toContain("video-shoutout");
    } finally { target.database.close(); }
  });

  it("rejects a schema-22 archive with incomplete Screen Effects tables", async () => {
    const target = createRealService();
    try {
      const archive = await target.service.exportArchive();
      delete archive.configuration.tables.screen_effect_bindings;
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      const preflight = await target.service.preflight(archive);

      expect(preflight.state).toBe("invalid");
      expect(preflight.blockers).toEqual(expect.arrayContaining([
        expect.objectContaining({ summary: "Backup Screen Effects configuration is missing" })
      ]));
    } finally {
      target.database.close();
    }
  });

  it("explicitly rejects an older database schema even when the archive format is supported", async () => {
    const target = createRealService();
    try {
      const archive = await target.service.exportArchive();
      archive.manifest.schemaVersion = 18;
      delete archive.configuration.tables.audio_output_routes;
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      const previous = target.snapshotRepository.captureRestorePoint();

      const preflight = await target.service.preflight(archive);

      expect(preflight.state).toBe("invalid");
      expect(preflight.blockers).toEqual(expect.arrayContaining([
        expect.objectContaining({ summary: "Backup schema is not supported", cause: expect.stringContaining("schema 18") })
      ]));
      await expect(target.service.restore({
        archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true
      })).rejects.toMatchObject({ code: "RESTORE_PREFLIGHT_REQUIRED" });
      expect(target.snapshotRepository.captureRestorePoint()).toEqual(previous);
    } finally {
      target.database.close();
    }
  });

  it("keeps older backups restorable after the next migration without editing the schema rule", async () => {
    // Simulates the app one migration ahead of this checkout: the restorable range must follow the current schema.
    const next = createRealService({ schemaVersion: currentSchemaVersion + 1 });
    const unsupported = (blockers: readonly { readonly summary: string }[]) => blockers.some(entry => entry.summary === "Backup schema is not supported");
    try {
      const archive = await next.service.exportArchive();
      archive.manifest.schemaVersion = currentSchemaVersion;
      const previous = await next.service.preflight(archive);
      expect(previous.state).toBe("valid");
      for (const schemaVersion of [19, 30, currentSchemaVersion]) {
        archive.manifest.schemaVersion = schemaVersion;
        expect(unsupported((await next.service.preflight(archive)).blockers)).toBe(false);
      }
      for (const schemaVersion of [18, currentSchemaVersion + 2]) {
        archive.manifest.schemaVersion = schemaVersion;
        const preflight = await next.service.preflight(archive);
        expect(preflight.state).toBe("invalid");
        expect(unsupported(preflight.blockers)).toBe(true);
      }
    } finally {
      next.database.close();
    }
  });

  it("rolls back replaced route definitions, local bindings, and default/variation assignments together", async () => {
    const source = createRealService();
    const target = createRealService();
    try {
      await seedRoutedAlerts(source.database);
      await seedRoutedAlerts(target.database);
      const routes = new SqliteAudioOutputRouteRepository(target.database.connection);
      routes.save({ id: "route-headphones", name: "Previous headphones", deviceId: "target-endpoint", deviceLabel: "Target headset", autoFollowDeviceName: false });
      const documents = new SqliteAlertEditorDocumentRepository(target.database.connection);
      for (const id of ["rule-routed", "rule-routed-default"]) {
        const document = await documents.find(id);
        if (document === null) throw new Error("Routed fixture document is required");
        await documents.save({ ...document, outputs: { browserSource: false, deviceRouteIds: ["route-stream"] } });
      }
      const previous = target.snapshotRepository.captureRestorePoint();
      let replacedRoute: ReturnType<SqliteAudioOutputRouteRepository["findById"]> = null;
      let replacedDocument: AlertEditorDocument | null = null;
      target.service = createRealService({
        database: target.database,
        updateConfig: async () => {
          replacedRoute = routes.findById("route-headphones");
          replacedDocument = await documents.find("rule-routed");
          throw new Error("Target config is locked");
        }
      }).service;
      const archive = await source.service.exportArchive();
      const preflight = await target.service.preflight(archive);

      await expect(target.service.restore({
        archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true
      })).rejects.toMatchObject({ code: "RESTORE_FAILED" });

      expect(replacedRoute).toEqual({ id: "route-headphones", name: "Headphones", deviceId: null, deviceLabel: null, autoFollowDeviceName: false });
      expect(replacedDocument).toMatchObject({ outputs: { browserSource: false, deviceRouteIds: ["route-headphones"] } });
      expect(target.snapshotRepository.captureRestorePoint()).toEqual(previous);
      expect(routes.findById("route-headphones")).toEqual({
        id: "route-headphones", name: "Previous headphones", deviceId: "target-endpoint", deviceLabel: "Target headset", autoFollowDeviceName: false
      });
      for (const id of ["rule-routed", "rule-routed-default"]) {
        await expect(documents.find(id)).resolves.toMatchObject({ outputs: { browserSource: false, deviceRouteIds: ["route-stream"] } });
      }
    } finally {
      source.database.close();
      target.database.close();
    }
  });

  it("holds the maintenance gate across asynchronous backup work so route mutations cannot race restore", async () => {
    const gate = new RuntimeMaintenanceGate();
    const target = createRealService();
    let markBackupStarted!: () => void;
    let releaseBackup!: () => void;
    const backupStarted = new Promise<void>((resolve) => { markBackupStarted = resolve; });
    const backupReleased = new Promise<void>((resolve) => { releaseBackup = resolve; });
    try {
      await seedRoutedAlerts(target.database);
      target.service = createRealService({
        database: target.database,
        runExclusive: (work) => gate.runMaintenance(work),
        writeSafetyBackup: async () => {
          markBackupStarted();
          await backupReleased;
          return "C:/safe/pre-restore.streamjams-backup";
        }
      }).service;
      const archive = await target.service.exportArchive();
      const preflight = await target.service.preflight(archive);
      const restoring = target.service.restore({
        archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true
      });
      try {
        await backupStarted;
        expect(() => gate.runConfigurationMutation(() => target.database.connection.prepare(
          "UPDATE audio_output_routes SET name = 'Racing edit' WHERE id = 'route-headphones'"
        ).run())).toThrow(RuntimeMaintenanceUnavailableError);
        await expect(gate.runIntake(async () => undefined)).rejects.toBeInstanceOf(RuntimeMaintenanceUnavailableError);
      } finally {
        releaseBackup();
        await restoring;
      }
      expect(new SqliteAudioOutputRouteRepository(target.database.connection).findById("route-headphones"))
        .toEqual({ id: "route-headphones", name: "Headphones", deviceId: null, deviceLabel: null, autoFollowDeviceName: false });
      expect(() => gate.runConfigurationMutation(() => undefined)).not.toThrow();
    } finally {
      target.database.close();
    }
  });

  it("exports all registered assets and only allowlisted secret-free configuration", async () => {
    const { service } = createService();

    const archive = await service.exportArchive();

    expect(archive.manifest).toMatchObject({
      format: "stream-jams-backup",
      archiveVersion: 2,
      appVersion: "1.2.3",
      schemaVersion: 9,
      assetCount: 1,
      totalAssetBytes: pngBytes.length
    });
    expect(archive.assets[0]).toMatchObject({
      id: asset.id,
      filename: asset.originalFileName,
      checksum: asset.checksum,
      dataBase64: pngBytes.toString("base64")
    });
    expect(JSON.stringify(archive)).not.toMatch(/oauth|accessToken|secret_ref|route_key|key_hash/iu);
    expect(JSON.stringify(archive)).toContain("configured-blocked-term");
    expect(JSON.stringify(archive)).not.toMatch(/preview sample|original viewer text|credentials|route keys|sessions|raw provider payloads|operational logs/iu);
  });

  it("rejects version-one archives because they did not capture variant order", async () => {
    const { service } = createService();
    const archive = await service.exportArchive();
    const legacy = structuredClone(archive) as unknown as { manifest: { archiveVersion: number } };
    legacy.manifest.archiveVersion = 1;

    await expect(service.preflight(legacy)).resolves.toMatchObject({
      state: "invalid",
      blockers: [expect.objectContaining({
        summary: "Backup variant order was not captured",
        nextStep: "Export a new backup from the source installation."
      })]
    });
  });

  it("preserves reward membership arrays and legacy exact conditions through export, preflight, and restore", async () => {
    const source = createRealService();
    const target = createRealService();
    const sharedRule = createRewardRule("rule-shared", {
      field: "channelPointReward",
      operator: "oneOf",
      value: ["reward-third", "reward-first", "reward-second"]
    });
    const legacyRule = createRewardRule("rule-legacy", {
      field: "channelPointReward",
      operator: "equals",
      value: "reward-legacy"
    });

    try {
      const sourceAlerts = new SqliteAlertRepository(source.database.connection);
      await sourceAlerts.saveRule(sharedRule);
      await sourceAlerts.saveRule(legacyRule);

      const archive = await source.service.exportArchive();
      const preflight = await target.service.preflight(archive);
      expect(preflight.state).toBe("valid");

      await target.service.restore({
        archive,
        archiveId: preflight.archiveId!,
        confirmation: "RESTORE",
        regenerateRouteKeys: true
      });

      const restoredAlerts = new SqliteAlertRepository(target.database.connection);
      await expect(restoredAlerts.findRuleById(sharedRule.id)).resolves.toEqual(sharedRule);
      await expect(restoredAlerts.findRuleById(legacyRule.id)).resolves.toEqual(legacyRule);
    } finally {
      source.database.close();
      target.database.close();
    }
  });

  it("reports checksum blockers and never enables an invalid archive", async () => {
    const { service } = createService();
    const archive = await service.exportArchive();
    const invalid = structuredClone(archive);
    invalid.assets[0] = { ...invalid.assets[0]!, dataBase64: Buffer.from("changed").toString("base64") };

    const preflight = await service.preflight(invalid);

    expect(preflight.state).toBe("invalid");
    expect(preflight.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ summary: "Backup asset checksum does not match" })
    ]));
  });

  it("returns an actionable invalid summary when export readiness fails", async () => {
    const { service } = createService({ readAsset: vi.fn().mockRejectedValue(new Error("Asset file is missing")) });

    await expect(service.summary()).resolves.toMatchObject({
      state: "invalid",
      blockers: [expect.objectContaining({
        summary: "Configuration backup is not ready",
        cause: "Asset file is missing",
        referenceId: "ref-backup-test"
      })]
    });
  });

  it("rejects an oversized registered asset library before reading asset bytes", async () => {
    const readAsset = vi.fn(async () => pngBytes);
    const { service } = createService({
      assetRecords: [{ ...asset, sizeBytes: configurationBackupLimits.maxTotalAssetBytes }],
      readAsset
    });

    await expect(service.exportArchive()).rejects.toThrow("exceed the supported in-process backup size");
    expect(readAsset).not.toHaveBeenCalled();
  });

  it("returns a valid impact summary and blocks it when live intake is active", async () => {
    const ready = createService();
    const archive = await ready.service.exportArchive();

    await expect(ready.service.preflight(archive)).resolves.toMatchObject({
      state: "valid",
      impact: { configurationRecords: 4, providers: 1, alertSets: 1, assets: 1, preferences: 1, browserOutputs: 1 }
    });

    const live = createService({ runtime: { intakeActive: true, playbackActive: false, queuedPlaybackCount: 0 } });
    await expect(live.service.preflight(archive)).resolves.toMatchObject({
      state: "blocked-live",
      blockers: [expect.objectContaining({ summary: "Restore is blocked while Stream Jams is live" })]
    });
  });

  it("rechecks playback that starts after preflight before creating a safety backup or replacing data", async () => {
    const runtime = { intakeActive: false, playbackActive: false, queuedPlaybackCount: 0 };
    const writeSafetyBackup = vi.fn(async () => "C:/safe/pre-restore.streamjams-backup");
    const { service, replace } = createService({ runtime, writeSafetyBackup });
    const archive = await service.exportArchive();
    const preflight = await service.preflight(archive);
    expect(preflight.state).toBe("valid");
    runtime.playbackActive = true;

    await expect(service.restore({
      archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true
    })).rejects.toMatchObject({ code: "RESTORE_LIVE_BLOCKED" });

    expect(writeSafetyBackup).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("stops before mutation when the safety backup cannot be written", async () => {
    const replace = replacementMock();
    const { service } = createService({
      replace,
      writeSafetyBackup: vi.fn().mockRejectedValue(new Error("Disk is read-only"))
    });
    const archive = await service.exportArchive();
    const preflight = await service.preflight(archive);

    await expect(service.restore({
      archive,
      archiveId: preflight.archiveId!,
      confirmation: "RESTORE",
      regenerateRouteKeys: true
    })).rejects.toMatchObject({
      code: "SAFETY_BACKUP_FAILED"
    } satisfies Partial<ConfigurationRestoreBlockedError>);
    expect(replace).not.toHaveBeenCalled();
  });

  it("restores staged assets, preserves target storage paths, and regenerates outputs", async () => {
    const replace = replacementMock();
    const updateConfig = vi.fn(async (patch: AppConfigUpdate) => {
      void patch;
      return appConfig;
    });
    const regenerateOutput = vi.fn(async (_output, origin: string) => ({ label: "Landscape live", url: `${origin}/new-key` }));
    const { service } = createService({ replace, updateConfig, regenerateOutput });
    const archive = await service.exportArchive();
    archive.configuration.appConfig = {
      ...archive.configuration.appConfig,
      server: { host: "127.0.0.1", port: 40123 },
      storage: { dataDirectory: "D:/other/data", assetDirectory: "D:/other/assets" },
      desktop: { closeToTray: false }
    };
    archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
    const preflight = await service.preflight(archive);

    const result = await service.restore({
      archive,
      archiveId: preflight.archiveId!,
      confirmation: "RESTORE",
      regenerateRouteKeys: true
    });

    expect(replace).toHaveBeenCalledWith(expect.objectContaining({
      assets: [expect.objectContaining({ id: asset.id, storagePath: expect.stringContaining("restore_") })]
    }));
    expect(updateConfig).toHaveBeenCalledWith(expect.objectContaining({
      server: { host: "127.0.0.1", port: 40123 },
      logging: appConfig.logging,
      playback: appConfig.playback,
      desktop: { closeToTray: false, gpuAcceleration: true }
    }));
    expect(updateConfig.mock.calls[0]?.[0]).not.toHaveProperty("storage");
    expect(regenerateOutput).toHaveBeenCalledWith(expect.anything(), "http://127.0.0.1:40123");
    expect(result).toMatchObject({
      state: "completed",
      safetyBackupPath: "C:/safe/pre-restore.streamjams-backup",
      regeneratedOutputs: [{ label: "Landscape live", url: "http://127.0.0.1:40123/new-key" }],
      reconnectProviders: ["Twitch"]
    });
  });

  it("reloads runtime state and replaces cached asset durations after persistence succeeds", async () => {
    const steps: string[] = [];
    const { service } = createService({
      replace: () => steps.push("replace"),
      updateConfig: async () => {
        steps.push("config");
        return appConfig;
      },
      reloadRuntimeConfiguration: () => { steps.push("reload"); },
      replaceAssetDurations: () => { steps.push("durations"); }
    });
    const archive = await service.exportArchive();
    const preflight = await service.preflight(archive);

    await expect(service.restore({
      archive,
      archiveId: preflight.archiveId!,
      confirmation: "RESTORE",
      regenerateRouteKeys: true
    })).resolves.toMatchObject({ state: "completed" });

    expect(steps).toEqual(["replace", "config", "reload", "durations"]);
  });

  it.each([
    ["replacement throws", { replace: () => { throw new Error("replace failed"); } }],
    ["config update throws", { updateConfig: async (): Promise<AppConfig> => { throw new Error("config failed"); } }],
    ["runtime reload throws every time", { reloadRuntimeConfiguration: () => { throw new Error("reload failed"); } }]
  ] as const)("re-derives overlay access after retiring recipients when %s", async (_name, failure) => {
    let access: "open" | "retired" = "open";
    const restores: string[] = [];
    const { service } = createService({
      ...failure,
      retireOverlayRecipients: () => { access = "retired"; },
      restoreOverlayRecipients: () => { access = "open"; restores.push("restored"); }
    });
    const archive = await service.exportArchive();
    const preflight = await service.preflight(archive);
    await expect(service.restore({ archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true }))
      .rejects.toMatchObject({ code: "RESTORE_FAILED" });
    expect(access).toBe("open");
    expect(restores).toEqual(["restored"]);
  });

  it("reports an overlay access rollback failure instead of hiding it, and re-derives access after success", async () => {
    const failing = createService({
      replace: () => { throw new Error("replace failed"); },
      restoreOverlayRecipients: () => { throw new Error("policy unavailable"); }
    });
    const archive = await failing.service.exportArchive();
    const preflight = await failing.service.preflight(archive);
    await expect(failing.service.restore({ archive, archiveId: preflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true }))
      .rejects.toMatchObject({ code: "RESTORE_FAILED", actionableError: { cause: expect.stringMatching(/Overlay access rollback failed: policy unavailable/u) } });

    const steps: string[] = [];
    const succeeding = createService({ retireOverlayRecipients: () => steps.push("retire"), restoreOverlayRecipients: () => steps.push("restore") });
    const okArchive = await succeeding.service.exportArchive();
    const okPreflight = await succeeding.service.preflight(okArchive);
    await expect(succeeding.service.restore({ archive: okArchive, archiveId: okPreflight.archiveId!, confirmation: "RESTORE", regenerateRouteKeys: true }))
      .resolves.toMatchObject({ state: "completed" });
    expect(steps).toEqual(["retire", "restore"]);
  });

  it("restores the previous app config when runtime reload fails after the restored config is written", async () => {
    let persistedConfig = appConfig;
    const updateConfig = vi.fn(async (patch: AppConfigUpdate): Promise<AppConfig> => {
      persistedConfig = appConfigSchema.parse({
        desktop: { ...persistedConfig.desktop, ...patch.desktop },
        server: { ...persistedConfig.server, ...patch.server },
        storage: { ...persistedConfig.storage, ...patch.storage },
        logging: { ...persistedConfig.logging, ...patch.logging },
        playback: { ...persistedConfig.playback, ...patch.playback }
      });
      return persistedConfig;
    });
    let reloadCount = 0;
    const { service } = createService({
      updateConfig,
      reloadRuntimeConfiguration: () => {
        reloadCount += 1;
        if (reloadCount === 1) throw new Error("reload failed");
      }
    });
    const archive = await service.exportArchive();
    const archivedConfig = appConfigSchema.parse(archive.configuration.appConfig);
    archive.configuration.appConfig = {
      ...archivedConfig,
      desktop: { closeToTray: false },
      server: { ...archivedConfig.server, port: 40123 }
    };
    archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
    const preflight = await service.preflight(archive);

    await expect(service.restore({
      archive,
      archiveId: preflight.archiveId!,
      confirmation: "RESTORE",
      regenerateRouteKeys: true
    })).rejects.toMatchObject({ code: "RESTORE_FAILED" });

    expect(updateConfig).toHaveBeenCalledTimes(2);
    expect(updateConfig.mock.calls[0]?.[0].desktop).toEqual({ closeToTray: false, gpuAcceleration: true });
    expect(updateConfig.mock.calls[1]?.[0].desktop).toEqual({ closeToTray: true, gpuAcceleration: true });
    expect(persistedConfig).toEqual(appConfig);
  });

  const restoreFailureCases = ["replacement", "config update", "runtime reload"] as const;
  it.each(restoreFailureCases)("restores the persisted and active runtime policy when %s fails", async (failure) => {
    const backupPolicy: ModerationSettings = {
      renderedText: { maxLength: 200, blockedTerms: ["backup-rendered"], stripUrls: true },
      ttsText: { maxLength: 160, blockedTerms: ["backup-tts"], stripUrls: false }
    };
    const previousPolicy: ModerationSettings = {
      renderedText: { maxLength: 333, blockedTerms: ["previous-rendered"], stripUrls: false },
      ttsText: { maxLength: 222, blockedTerms: ["previous-tts"], stripUrls: true }
    };
    const source = createRealService({ initialPolicy: backupPolicy });
    const target = createRealService({ initialPolicy: previousPolicy });
    try {
      const archive = await source.service.exportArchive();
      const observedRuntimePolicies: ModerationSettings[] = [];
      let reloadCount = 0;
      const updateConfig = failure === "config update"
        ? async (): Promise<AppConfig> => { throw new Error("config failed"); }
        : async (): Promise<AppConfig> => appConfig;
      target.service = createRealService({
        database: target.database,
        updateConfig,
        reloadRuntimeConfiguration: () => {
          const active = target.moderationSettingsRepository.read();
          if (active === null) throw new Error("Active moderation policy is missing");
          observedRuntimePolicies.push(active);
          reloadCount += 1;
          if (failure === "runtime reload" && reloadCount === 1) throw new Error("reload failed");
        }
      }).service;
      if (failure === "replacement") {
        target.database.connection.exec(`
          CREATE TRIGGER reject_backup_policy
          BEFORE INSERT ON alert_moderation_settings
          WHEN NEW.rendered_max_length = 200
          BEGIN SELECT RAISE(FAIL, 'replace failed'); END;
        `);
      }
      const preflight = await target.service.preflight(archive);

      await expect(target.service.restore({
        archive,
        archiveId: preflight.archiveId!,
        confirmation: "RESTORE",
        regenerateRouteKeys: true
      })).rejects.toMatchObject({ code: "RESTORE_FAILED" });

      expect(target.moderationSettingsRepository.read()).toEqual(previousPolicy);
      expect(observedRuntimePolicies.at(-1)).toEqual(previousPolicy);
      expect(observedRuntimePolicies).toEqual(
        failure === "runtime reload" ? [backupPolicy, previousPolicy] : [previousPolicy]
      );
    } finally {
      source.database.close();
      target.database.close();
    }
  });

  it("blocks an invalid moderation policy in preflight before replacement", async () => {
    const source = createRealService();
    const target = createRealService();
    try {
      const archive = await source.service.exportArchive();
      const [policy] = archive.configuration.tables.alert_moderation_settings ?? [];
      if (policy === undefined) throw new Error("Archived moderation policy is required");
      archive.configuration.tables.alert_moderation_settings = [{ ...policy, rendered_blocked_terms_json: "[1]" }];
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      const replace = vi.spyOn(target.snapshotRepository, "replace");
      const previousPolicy = target.moderationSettingsRepository.read();
      const preflight = await target.service.preflight(archive);

      expect(preflight.state).toBe("invalid");
      await expect(target.service.restore({
        archive,
        archiveId: preflight.archiveId!,
        confirmation: "RESTORE",
        regenerateRouteKeys: true
      })).rejects.toMatchObject({ code: "RESTORE_PREFLIGHT_REQUIRED" });
      expect(replace).not.toHaveBeenCalled();
      expect(target.moderationSettingsRepository.read()).toEqual(previousPolicy);
    } finally {
      source.database.close();
      target.database.close();
    }
  });

  it("canonicalizes blocked terms while restoring a validated moderation policy", async () => {
    const source = createRealService();
    const target = createRealService();
    try {
      const archive = await source.service.exportArchive();
      const [policy] = archive.configuration.tables.alert_moderation_settings ?? [];
      if (policy === undefined) throw new Error("Archived moderation policy is required");
      archive.configuration.tables.alert_moderation_settings = [{
        ...policy,
        rendered_blocked_terms_json: '["  Alpha  ","alpha","BETA"," beta "]',
        tts_blocked_terms_json: '["  TTS alpha  ","tts ALPHA"]'
      }];
      archive.manifest.configurationChecksum = ConfigurationBackupService.configurationChecksum(archive.configuration);
      const preflight = await target.service.preflight(archive);

      expect(preflight.state).toBe("valid");
      await expect(target.service.restore({
        archive,
        archiveId: preflight.archiveId!,
        confirmation: "RESTORE",
        regenerateRouteKeys: true
      })).resolves.toMatchObject({ state: "completed" });

      expect(target.moderationSettingsRepository.read()).toEqual({
        renderedText: { maxLength: 240, blockedTerms: ["Alpha", "BETA"], stripUrls: false },
        ttsText: { maxLength: 180, blockedTerms: ["TTS alpha"], stripUrls: true }
      });
      expect(target.database.connection.prepare(
        "SELECT rendered_blocked_terms_json, tts_blocked_terms_json FROM alert_moderation_settings WHERE id = 1"
      ).get()).toEqual({
        rendered_blocked_terms_json: '["Alpha","BETA"]',
        tts_blocked_terms_json: '["TTS alpha"]'
      });
      const rebackup = await target.service.exportArchive();
      expect(rebackup.configuration.tables.alert_moderation_settings).toEqual([{
        id: 1,
        rendered_max_length: 240,
        rendered_blocked_terms_json: '["Alpha","BETA"]',
        rendered_strip_urls: 0,
        tts_max_length: 180,
        tts_blocked_terms_json: '["TTS alpha"]',
        tts_strip_urls: 1
      }]);
    } finally {
      source.database.close();
      target.database.close();
    }
  });

  it("restores the complete operational database state when config replacement fails", async () => {
    const restorePoint = { providerSecret: "credential/provider-token", routeKeyHash: "route-hash" };
    const restoreRestorePoint = vi.fn();
    const deleteTokenSecrets = vi.fn(async () => undefined);
    const { service } = createService({
      captureRestorePoint: () => restorePoint,
      restoreRestorePoint,
      findConnectedTwitchAccountId: async () => "old-account",
      deleteTokenSecrets,
      updateConfig: vi.fn().mockRejectedValue(new Error("Config file is locked"))
    });
    const archive = await service.exportArchive();
    const preflight = await service.preflight(archive);

    await expect(service.restore({
      archive,
      archiveId: preflight.archiveId!,
      confirmation: "RESTORE",
      regenerateRouteKeys: true
    })).rejects.toMatchObject({ code: "RESTORE_FAILED" });

    expect(restoreRestorePoint).toHaveBeenCalledWith(restorePoint);
    expect(deleteTokenSecrets).not.toHaveBeenCalled();
  });

  it("reports old-asset cleanup failures without failing a completed restore", async () => {
    const { service } = createService({
      deleteAsset: vi.fn().mockRejectedValue(new Error("File is in use"))
    });
    const archive = await service.exportArchive();
    const preflight = await service.preflight(archive);

    const result = await service.restore({
      archive,
      archiveId: preflight.archiveId!,
      confirmation: "RESTORE",
      regenerateRouteKeys: true
    });

    expect(result.warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({
        summary: "Old asset files could not be removed",
        referenceId: "ref-backup-test"
      })
    ]));
  });

  it("removes old Twitch token references after a successful disconnected restore", async () => {
    const deleteTokenSecrets = vi.fn(async () => undefined);
    const { service } = createService({
      findConnectedTwitchAccountId: async () => "old-account",
      deleteTokenSecrets
    });
    const archive = await service.exportArchive();
    const preflight = await service.preflight(archive);

    const result = await service.restore({
      archive,
      archiveId: preflight.archiveId!,
      confirmation: "RESTORE",
      regenerateRouteKeys: true
    });

    expect(deleteTokenSecrets).toHaveBeenCalledExactlyOnceWith("old-account");
    expect(result.state).toBe("completed");
  });

  it("keeps restore completed and warns when an old Twitch secret cannot be removed", async () => {
    const { service } = createService({
      findConnectedTwitchAccountId: async () => "old-account",
      deleteTokenSecrets: vi.fn().mockRejectedValue(new Error("secret unavailable"))
    });
    const archive = await service.exportArchive();
    const preflight = await service.preflight(archive);

    const result = await service.restore({
      archive,
      archiveId: preflight.archiveId!,
      confirmation: "RESTORE",
      regenerateRouteKeys: true
    });

    expect(result.warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({
        summary: "Old Twitch credentials could not be removed",
        cause: expect.not.stringContaining("secret unavailable"),
        referenceId: "ref-backup-test"
      })
    ]));
  });
});

function createService(overrides: {
  readonly runtime?: { readonly intakeActive: boolean; readonly playbackActive: boolean; readonly queuedPlaybackCount: number };
  readonly replace?: ConfigurationSnapshotRepository["replace"];
  readonly updateConfig?: ConfigurationBackupServiceOptions["configStore"]["updateConfig"];
  readonly writeSafetyBackup?: ConfigurationBackupServiceOptions["safetyBackupStore"]["write"];
  readonly regenerateOutput?: ConfigurationBackupServiceOptions["regenerateOutput"];
  readonly readAsset?: ConfigurationBackupServiceOptions["assetStore"]["read"];
  readonly deleteAsset?: ConfigurationBackupServiceOptions["assetStore"]["delete"];
  readonly captureRestorePoint?: ConfigurationSnapshotRepository["captureRestorePoint"];
  readonly restoreRestorePoint?: ConfigurationSnapshotRepository["restoreRestorePoint"];
  readonly assetRecords?: readonly AssetRecord[];
  readonly findConnectedTwitchAccountId?: () => Promise<string | null>;
  readonly deleteTokenSecrets?: (accountId: string) => Promise<void>;
  readonly reloadRuntimeConfiguration?: () => void;
  readonly replaceAssetDurations?: (records: readonly AssetRecord[]) => void;
  readonly validate?: ConfigurationSnapshotRepository["validate"];
  readonly retireOverlayRecipients?: () => void;
  readonly restoreOverlayRecipients?: () => void;
} = {}) {
  const replace = overrides.replace ?? replacementMock();
  const options: ConfigurationBackupServiceOptions = {
    appVersion: "1.2.3",
    schemaVersion: 9,
    now: () => new Date("2026-07-15T05:00:00.000Z"),
    generateReferenceId: () => "ref-backup-test",
    configStore: {
      readConfig: async () => appConfig,
      updateConfig: overrides.updateConfig ?? (async () => appConfig)
    },
    snapshotRepository: {
      snapshot: () => ({
        tables: {
          alert_collections: [{ id: "set-default", name: "Everyday", enabled: 1 }],
          asset_metadata: [{ id: asset.id, original_file_name: asset.originalFileName, media_type: asset.mediaType, mime_type: asset.mimeType, size_bytes: asset.sizeBytes, checksum: asset.checksum }],
          provider_registrations: [{ id: "provider-twitch", name: "Twitch", kind: "twitch", capability: "event-source", non_secret_config_json: "{}", active: 0, connection_state: "disconnected", intake_state: "inactive", validated_at: null, error_json: null, available_voices_json: "[]", tts_safety_json: null, created_at: "2026-07-15T04:00:00.000Z", updated_at: "2026-07-15T04:00:00.000Z" }],
          alert_moderation_settings: [{ id: 1, rendered_max_length: 240, rendered_blocked_terms_json: '["configured-blocked-term"]', rendered_strip_urls: 0, tts_max_length: 180, tts_blocked_terms_json: '["configured-blocked-term"]', tts_strip_urls: 1 }]
        },
        providerReconnectMetadata: [{ id: "provider-twitch", name: "Twitch", kind: "twitch" }],
        overlayOutputs: [{ overlayId: "default", scope: "module", moduleId: "alerts", purpose: "live", targetProfileId: "landscape" }]
      }),
      validate: overrides.validate ?? (() => []),
      replace,
      captureRestorePoint: overrides.captureRestorePoint ?? (() => ({ marker: "current" })),
      restoreRestorePoint: overrides.restoreRestorePoint ?? (() => undefined)
    },
    assetRepository: { list: async () => overrides.assetRecords ?? [asset] },
    assetStore: {
      read: overrides.readAsset ?? (async () => pngBytes),
      write: async (input) => ({ storagePath: `image/${input.assetId}-${input.storageVersion}.png` }),
      delete: overrides.deleteAsset ?? (async () => undefined)
    },
    assetValidator: {
      validate: () => ({ accepted: true, reason: null, mediaType: "image", normalizedExtension: ".png" })
    },
    getRuntime: async () => overrides.runtime ?? { intakeActive: false, playbackActive: false, queuedPlaybackCount: 0 },
    getAvailableBytes: async () => 1_000_000,
    safetyBackupStore: {
      write: overrides.writeSafetyBackup ?? (async () => "C:/safe/pre-restore.streamjams-backup")
    },
    regenerateOutput: overrides.regenerateOutput ?? (async (_output, origin) => ({ label: "Landscape live", url: `${origin}/new-key` })),
    ...(overrides.replaceAssetDurations === undefined ? {} : { assetDurationCatalog: { replace: overrides.replaceAssetDurations } }),
    twitchCredentials: {
      findConnectedAccountId: overrides.findConnectedTwitchAccountId ?? (async () => null),
      deleteTokenSecrets: overrides.deleteTokenSecrets ?? (async () => undefined)
    },
    ...(overrides.reloadRuntimeConfiguration === undefined ? {} : { reloadRuntimeConfiguration: overrides.reloadRuntimeConfiguration }),
    ...(overrides.retireOverlayRecipients === undefined ? {} : { retireOverlayRecipients: overrides.retireOverlayRecipients }),
    ...(overrides.restoreOverlayRecipients === undefined ? {} : { restoreOverlayRecipients: overrides.restoreOverlayRecipients })
  };
  return { service: new ConfigurationBackupService(options), replace };
}

function createRealService(overrides: {
  readonly regenerateOutput?: ConfigurationBackupServiceOptions["regenerateOutput"];
  readonly database?: StreamJamsDatabase;
  readonly initialPolicy?: ModerationSettings;
  readonly updateConfig?: ConfigurationBackupServiceOptions["configStore"]["updateConfig"];
  readonly reloadRuntimeConfiguration?: () => void;
  readonly runExclusive?: ConfigurationBackupServiceOptions["runExclusive"];
  readonly writeSafetyBackup?: ConfigurationBackupServiceOptions["safetyBackupStore"]["write"];
  readonly schemaVersion?: number;
} = {}) {
  const database = overrides.database ?? createInMemoryStreamJamsDatabase();
  if (overrides.database === undefined) {
    database.connection.prepare("INSERT INTO alert_collections (id, name, enabled) VALUES (?, ?, ?)")
      .run("set-default", "Everyday", 1);
  }
  const moderationSettingsRepository = new SqliteModerationSettingsRepository(database.connection);
  if (overrides.initialPolicy !== undefined) {
    moderationSettingsRepository.replace(overrides.initialPolicy);
  }
  const snapshotRepository = new SqliteConfigurationSnapshotRepository(database.connection);
  const options: ConfigurationBackupServiceOptions = {
    appVersion: "1.2.3",
    schemaVersion: overrides.schemaVersion ?? currentSchemaVersion,
    now: () => new Date("2026-07-15T05:00:00.000Z"),
    generateReferenceId: () => "ref-backup-test",
    configStore: {
      readConfig: async () => appConfig,
      updateConfig: overrides.updateConfig ?? (async () => appConfig)
    },
    snapshotRepository,
    assetRepository: { list: async () => [] },
    assetStore: {
      read: async () => Buffer.alloc(0),
      write: async (input) => ({ storagePath: `image/${input.assetId}-${input.storageVersion}.png` }),
      delete: async () => undefined
    },
    assetValidator: {
      validate: () => ({ accepted: true, reason: null, mediaType: "image", normalizedExtension: ".png" })
    },
    getRuntime: async () => ({ intakeActive: false, playbackActive: false, queuedPlaybackCount: 0 }),
    getAvailableBytes: async () => 1_000_000,
    safetyBackupStore: { write: overrides.writeSafetyBackup ?? (async () => "C:/safe/pre-restore.streamjams-backup") },
    regenerateOutput: overrides.regenerateOutput ?? (async (_output, origin) => ({ label: "Landscape live", url: `${origin}/new-key` })),
    ...(overrides.reloadRuntimeConfiguration === undefined ? {} : { reloadRuntimeConfiguration: overrides.reloadRuntimeConfiguration }),
    ...(overrides.runExclusive === undefined ? {} : { runExclusive: overrides.runExclusive })
  };
  return {
    service: new ConfigurationBackupService(options),
    database,
    moderationSettingsRepository,
    snapshotRepository
  };
}

function checksum(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function replacementMock() {
  return vi.fn((input: Parameters<ConfigurationSnapshotRepository["replace"]>[0]) => {
    void input;
  });
}

function createRewardRule(id: string, condition: AlertRule["conditions"][number]): AlertRule {
  return {
    id,
    name: id === "rule-shared" ? "Shared rewards" : "Legacy reward",
    eventType: "channel_point_redemption",
    enabled: false,
    collectionIds: ["set-default"],
    conditions: [condition],
    variants: [{
      id: `${id}-default`,
      name: "Default",
      enabled: false,
      weight: 1,
      visualAssetId: null,
      audioAssetId: null,
      textTemplate: "{userName} redeemed {rewardTitle}!",
      ttsConfig: null,
      durationMs: 5_000,
      layout: { x: 640, y: 760, width: 640, height: 180, zIndex: 10 }
    }],
    cooldownSeconds: 0,
    priority: 0
  };
}

async function seedRoutedAlerts(database: StreamJamsDatabase): Promise<void> {
  const routes = new SqliteAudioOutputRouteRepository(database.connection);
  routes.save({ id: "route-headphones", name: "Headphones", deviceId: "source-endpoint-headphones", deviceLabel: "Source headset", autoFollowDeviceName: false });
  routes.save({ id: "route-stream", name: "Stream mix", deviceId: "source-endpoint-stream", deviceLabel: "Source mixer", autoFollowDeviceName: false });
  await new SqliteAlertRepository(database.connection).saveRule(createRewardRule("rule-routed", {
    field: "channelPointReward", operator: "equals", value: "reward-routed"
  }));
  const documents = new SqliteAlertEditorDocumentRepository(database.connection);
  const document: AlertEditorDocument = { schemaVersion: 1,
    id: "rule-routed", setId: "set-default", providerKind: "twitch", eventType: "channel_point_redemption",
    kind: "default", parentAlertId: null, name: "Routed reward", enabled: false,
    conditions: [], variantConditions: [], weight: 1, priority: null,
    cooldownSeconds: 0, rulePriority: 0, durationMs: 5_000,
    outputs: { browserSource: false, deviceRouteIds: ["route-headphones"] }, layers: [],
    targetProfiles: [
      { id: "landscape", enabled: false, reviewState: "needs-review", layerLayouts: [] },
      { id: "vertical", enabled: false, reviewState: "needs-review", layerLayouts: [] }
    ],
    samplePayloads: [{ id: "normal", label: "Normal", kind: "built-in", payload: {} }]
  };
  await documents.save(document);
  await documents.save({
    ...document, id: "rule-routed-default", kind: "variation", parentAlertId: document.id,
    outputs: { browserSource: true, deviceRouteIds: ["route-stream", "route-headphones"] }
  });
}
