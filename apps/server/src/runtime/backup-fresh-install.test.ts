import { configurationBackupArchiveSchema } from "@stream-jams/core";
import { expect, it } from "vitest";
import { createProviderSecurityRuntimeFixture } from "../test-support/provider-security-runtime-fixture.js";

it("exports and restores on an install where nothing has loaded the alert sets yet", async () => {
  const fixture = await createProviderSecurityRuntimeFixture();
  try {
    await fixture.start();
    const db = fixture.runtime.composition.database.connection;
    const activeSets = () => db.prepare("SELECT count(*) AS count FROM alert_collections WHERE enabled = 1").get()?.count;
    expect(activeSets()).toBe(0);

    const exported = await fixture.request("/management/settings/backup");
    expect(exported.status, await exported.clone().text()).toBe(200);
    const archive = configurationBackupArchiveSchema.parse(await exported.json());
    expect(archive.configuration.tables.alert_collections).toEqual([expect.objectContaining({ name: "Default", enabled: 1 })]);

    // Back to an install without sets: restore makes its own safety export first.
    for (const table of ["alert_editor_documents", "alert_rule_management_metadata", "alert_set_metadata", "alert_rule_collections", "alert_rule_conditions", "alert_variants", "alert_rules", "alert_collections"]) db.prepare(`DELETE FROM ${table}`).run();
    const preflight = await (await fixture.request("/management/settings/backup/preflight", "POST", archive)).json() as { state: string; archiveId: string };
    expect(preflight.state).toBe("valid");
    const restored = await fixture.request("/management/settings/backup/restore", "POST", { archive, archiveId: preflight.archiveId, confirmation: "RESTORE", regenerateRouteKeys: true });
    expect(restored.status, await restored.clone().text()).toBe(200);
    expect(activeSets()).toBe(1);
  } finally { await fixture.close(); }
});
