import {
  applyAlertStarterTheme,
  alertCreateInputSchema,
  alertEditorDocumentSchema,
  DefaultAlertService,
  DefaultModerationService,
  canonicalAlertEventTypes,
  type AlertCollection,
  type AlertEditorDocument,
  type AlertRepository,
  type AlertRule,
  type ExternalAlertIdentity
} from "@stream-jams/core";
import { describe, expect, it, vi } from "vitest";
import {
  AlertSetActivationBlockedError,
  AlertSetDeleteBlockedError,
  AlertSetNameConflictError,
  AlertSetNotFoundError,
  AlertVariationNameConflictError,
  AlertManagedLiveImpactConfirmationRequiredError,
  AlertSetManagementService,
  type AlertRuleManagementMetadata,
  type AlertSetMetadata,
  type AlertSetMetadataRepository
} from "./alert-set-management-service.js";
import type {
  AlertAggregateMutation,
  AlertAggregateMutationStore
} from "./alert-aggregate-mutation-store.js";
import {
  AlertEditorService,
  type AlertEditorDocumentRepository
} from "./alert-editor-service.js";

describe("AlertSetManagementService", () => {
  it("preserves independent alert-wide outputs through variations, duplicates and set copies", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const source = (await fixture.service.getSet(starter!.id)).inventory[0]!;
    const document = applyAlertStarterTheme(await fixture.alertEditorService.getDocument(source.id), "clean-signal");
    expect(document.outputs).toEqual({ browserSource: true, deviceRouteIds: [] });
    const outputs = { browserSource: false, deviceRouteIds: ["private", "stream"] };
    const video = { id: "video", name: "Video", type: "video" as const, visible: true, order: document.layers.length,
      animation: document.layers[0]!.animation, assetId: "clip", playEmbeddedAudio: true, audioVolume: 0.25 };
    await fixture.documents.save({ ...document, outputs, layers: [...document.layers, video] });
    const first = await fixture.service.createAlertVariation(source.id, { name: "First" });
    const sibling = await fixture.service.createAlertVariation(source.id, { name: "Sibling" });
    const firstDocument = (await fixture.documents.find(first.id))!;
    expect(firstDocument.outputs).toEqual(outputs);
    expect(firstDocument.layers.find(layer => layer.type === "video")).toEqual(video);
    await fixture.documents.save({ ...firstDocument, outputs: { browserSource: false, deviceRouteIds: [] },
      layers: firstDocument.layers.map(layer => layer.type === "video" ? { ...layer, playEmbeddedAudio: false, audioVolume: 0.8 } : layer) });
    expect((await fixture.documents.find(sibling.id))?.outputs).toEqual(outputs);
    expect((await fixture.documents.find(sibling.id))?.layers.find(layer => layer.type === "video")).toMatchObject({ playEmbeddedAudio: true, audioVolume: 0.25 });
    expect((await fixture.alertEditorService.getDocument(source.id)).outputs).toEqual(outputs);
    const variationCopy = await fixture.service.duplicateManagedAlert(sibling.id);
    const defaultCopy = await fixture.service.duplicateManagedAlert(source.id);
    for (const copy of [variationCopy, defaultCopy]) {
      const copied = (await fixture.documents.find(copy.id))!;
      expect(copied).toMatchObject({ enabled: false, outputs });
      expect(copied.layers.find(layer => layer.type === "video")).toMatchObject({ playEmbeddedAudio: true, audioVolume: 0.25, assetId: "clip" });
      expect(copied.targetProfiles.every(profile => !profile.enabled && profile.reviewState === "needs-review")).toBe(true);
    }
    const setCopy = await fixture.service.duplicateSet(starter!.id, { name: "Copied" });
    const copiedAlert = (await fixture.service.getSet(setCopy.id)).inventory.find(row => row.name === source.name && row.kind === "default")!;
    expect((await fixture.documents.find(copiedAlert.id))?.outputs).toEqual(outputs);
    expect((await fixture.documents.find(copiedAlert.id))?.layers.find(layer => layer.type === "video")).toMatchObject({ playEmbeddedAudio: true, audioVolume: 0.25 });
  });

  it("auto-creates an active starter set with disabled needs-review alerts", async () => {
    const fixture = createFixture();

    const sets = await fixture.service.listSets();
    const detail = await fixture.service.getSet(sets[0]!.id);

    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({
      name: "Default",
      active: true,
      starter: true,
      starterReviewState: "pending",
      enabledAlertCount: 0
    });
    expect(sets[0]?.validationIssues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "NO_ENABLED_ALERTS", severity: "blocker" })])
    );
    expect(detail.inventory).toHaveLength(4);
    expect(detail.inventory.map((alert) => alert.eventType)).toEqual([
      "follow", "subscription", "raid", "channel_point_redemption"
    ]);
    expect(detail.inventory.map((alert) => alert.name)).toEqual([
      "New follower", "New subscriber", "New raid", "Custom reward"
    ]);
    expect(detail.inventory.map((alert) => alert.previewText)).toEqual([
      "Thanks for following, {userName}!",
      "Thanks for subscribing, {userName}!",
      "Welcome raiders from {userName}!",
      "{userName} redeemed {rewardTitle}!"
    ]);
    expect(detail.inventory.every((row) => !row.enabled && row.reviewState === "needs-review")).toBe(true);
    expect(detail.browserSources.map((output) => output.targetProfileId)).toEqual(["landscape", "vertical"]);
    const starterDocument = await fixture.alertEditorService.getDocument(detail.inventory[0]!.id);
    expect(alertEditorDocumentSchema.parse(starterDocument)).toEqual(starterDocument);
    expect(starterDocument.layers).toEqual([]);
    expect(starterDocument.targetProfiles.every((profile) => profile.layerLayouts.length === 0)).toBe(true);
  });

  it("derives set profile usage and activation impact from saved alert documents", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const alert = (await fixture.service.getSet(starter!.id)).inventory[0]!;
    await fixture.service.setAlertEnabled(alert.id, true);
    const saved = (await fixture.documents.find(alert.id))!;
    await fixture.documents.save({
      ...saved,
      targetProfiles: saved.targetProfiles.map((profile) => profile.id === "vertical"
        ? { ...profile, enabled: true, reviewState: "ready" as const }
        : { ...profile, enabled: false, reviewState: "needs-review" as const })
    });

    const detail = await fixture.service.getSet(starter!.id);
    expect(detail.overview.profileUsage).toEqual([
      { id: "landscape", enabledAlertCount: 0, playableAlertCount: 0, blockerCount: 0, warningCount: 0 },
      { id: "vertical", enabledAlertCount: 1, playableAlertCount: 1, blockerCount: 0, warningCount: 0 }
    ]);
    await expect(fixture.service.getActivationImpact(starter!.id)).resolves.toMatchObject({
      affectedTargetProfileIds: ["vertical"]
    });
  });

  it("hydrates compatibility documents when legacy alerts have no persisted editor document", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const alert = (await fixture.service.getSet(starter!.id)).inventory[0]!;
    await fixture.service.setAlertEnabled(alert.id, true);
    await fixture.documents.delete(alert.id);
    await fixture.metadataRepository.saveRule({
      ruleId: alert.id,
      providerKind: "twitch",
      reviewState: "ready",
      targetProfileIds: ["landscape"]
    });

    const detail = await fixture.service.getSet(starter!.id);

    expect(detail.overview.profileUsage).toEqual([
      { id: "landscape", enabledAlertCount: 1, playableAlertCount: 1, blockerCount: 0, warningCount: 0 },
      { id: "vertical", enabledAlertCount: 0, playableAlertCount: 0, blockerCount: 0, warningCount: 0 }
    ]);
    expect(detail.inventory[0]).toMatchObject({
      id: alert.id,
      reviewState: "ready",
      targetProfileIds: ["landscape"]
    });
    await expect(fixture.service.activateSet(starter!.id, false)).resolves.toMatchObject({
      activeSet: { id: starter!.id }
    });
  });

  it("reports an actionable activation blocker when enabled alerts have no playable profile", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const alert = (await fixture.service.getSet(starter!.id)).inventory[0]!;
    await fixture.service.setAlertEnabled(alert.id, true);

    const detail = await fixture.service.getSet(starter!.id);
    const impact = await fixture.service.getActivationImpact(starter!.id);

    expect(detail.overview.validationIssues).toContainEqual(expect.objectContaining({
      code: "NO_PLAYABLE_ENABLED_ALERT_PROFILE",
      severity: "blocker",
      message: "No enabled alert has a reviewed target profile."
    }));
    expect(impact.blockers).toContainEqual(expect.objectContaining({
      code: "NO_PLAYABLE_ENABLED_ALERT_PROFILE"
    }));
    await expect(fixture.service.activateSet(starter!.id, false)).rejects.toBeInstanceOf(
      AlertSetActivationBlockedError
    );
  });

  it("does not mark an alert for review only because a disabled profile needs review", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const alert = (await fixture.service.getSet(starter!.id)).inventory[0]!;
    await fixture.service.setAlertEnabled(alert.id, true);
    const saved = (await fixture.documents.find(alert.id))!;
    await fixture.documents.save({
      ...saved,
      targetProfiles: saved.targetProfiles.map((profile) => profile.id === "landscape"
        ? { ...profile, enabled: true, reviewState: "ready" as const }
        : { ...profile, enabled: false, reviewState: "needs-review" as const })
    });

    const row = (await fixture.service.getSet(starter!.id)).inventory[0]!;

    expect(row.reviewState).toBe("ready");
  });

  it("bulk-loads set metadata, rule metadata, and editor documents for set detail", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const findSet = vi.spyOn(fixture.metadataRepository, "findSet");
    const findRules = vi.spyOn(fixture.metadataRepository, "findRules");
    const findDocuments = vi.spyOn(fixture.documents, "findMany");
    const findRule = vi.spyOn(fixture.metadataRepository, "findRule");
    const findDocument = vi.spyOn(fixture.documents, "find");

    await fixture.service.getSet(starter!.id);

    expect(findSet).toHaveBeenCalledOnce();
    expect(findRules).toHaveBeenCalledOnce();
    expect(findDocuments).toHaveBeenCalledOnce();
    expect(findRule).not.toHaveBeenCalled();
    expect(findDocument).not.toHaveBeenCalled();
  });

  it("marks starter review complete without silently enabling alerts", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();

    const reviewed = await fixture.service.markStarterReviewComplete(starter!.id);
    const detail = await fixture.service.getSet(starter!.id);

    expect(reviewed.starterReviewState).toBe("complete");
    expect(detail.inventory.every((row) => !row.enabled)).toBe(true);
  });

  it("creates a disabled needs-review alert with empty layouts", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();

    const created = await fixture.service.createAlert(starter!.id, alertCreateInputSchema.parse({
      eventType: "cheer",
      name: "Big cheer"
    }));

    expect(created).toMatchObject({
      setId: starter!.id,
      providerKind: "twitch",
      eventType: "cheer",
      name: "Big cheer",
      kind: "default",
      enabled: false,
      reviewState: "needs-review",
      targetProfileIds: ["landscape", "vertical"],
      previewText: "Thanks for the cheer, {userName}!"
    });
    const persisted = await fixture.service.getSet(starter!.id);
    expect(persisted.inventory).toContainEqual(created);
    const document = await fixture.documents.find(created.id);
    expect(alertEditorDocumentSchema.parse(document)).toEqual(document);
    expect(document).toMatchObject({
      layers: [],
      targetProfiles: [
        expect.objectContaining({ id: "landscape", reviewState: "needs-review", layerLayouts: [] }),
        expect.objectContaining({ id: "vertical", reviewState: "needs-review", layerLayouts: [] })
      ]
    });
  });

  it("creates a Streamer.bot external alert and warns while no event source subscribes to its identity", async () => {
    let subscribed = false;
    const fixture = createFixture({ subscribed: () => subscribed });
    const [starter] = await fixture.service.listSets();
    const identity = { providerKind: "streamerbot" as const, sourceKey: "General", eventType: "Custom" };

    const created = await fixture.service.createAlert(starter!.id, alertCreateInputSchema.parse({
      eventType: "external_event",
      name: "Custom event",
      externalIdentity: identity
    }));

    expect(created).toMatchObject({
      providerKind: "streamerbot",
      eventType: "external_event",
      conditions: [],
      previewText: "{summary}",
      externalIdentity: identity,
      externalIdentitySubscribed: false
    });
    expect(await fixture.documents.find(created.id)).toMatchObject({
      eventType: "external_event",
      externalIdentity: identity,
      templateVariables: [
        expect.objectContaining({ key: "summary" }),
        expect.objectContaining({ key: "userName" }),
        expect.objectContaining({ key: "eventType" })
      ]
    });
    await fixture.alertRepository.saveRule({ ...(await fixture.alertRepository.findRuleById(created.id))!, enabled: true });
    const warning = expect.objectContaining({
      code: "EXTERNAL_EVENT_NOT_SUBSCRIBED",
      severity: "warning",
      providerKind: "streamerbot",
      alertId: created.id
    });
    expect((await fixture.service.getSet(starter!.id)).overview.validationIssues).toContainEqual(warning);

    subscribed = true;
    const detail = await fixture.service.getSet(starter!.id);
    expect(detail.overview.validationIssues).not.toContainEqual(warning);
    expect(detail.inventory.find((row) => row.id === created.id)?.externalIdentitySubscribed).toBe(true);
  });

  it("rejects external alerts without a valid identity and canonical alerts with one", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const identity = { providerKind: "streamerbot" as const, sourceKey: "General", eventType: "Custom" };

    await expect(fixture.service.createAlert(starter!.id, { eventType: "external_event", name: "Missing" })).rejects.toThrow(/external identity/u);
    await expect(fixture.service.createAlert(starter!.id, { eventType: "follow", name: "Follow", externalIdentity: identity })).rejects.toThrow(/external identity/u);
    await expect(fixture.service.createAlert(starter!.id, { eventType: "external_event", name: "Control", externalIdentity: { ...identity, eventType: "\u0085" } })).rejects.toThrow();
    expect((await fixture.service.getSet(starter!.id)).inventory.some((row) => row.eventType === "external_event")).toBe(false);
  });

  it("creates an empty document in the same aggregate as its rule and metadata", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const commit = vi.spyOn(fixture.mutationStore, "commit");

    const created = await fixture.service.createAlert(starter!.id, alertCreateInputSchema.parse({
      eventType: "raid",
      name: "Big raid"
    }));

    expect(commit).toHaveBeenCalledOnce();
    const mutation = commit.mock.calls[0]![0];
    expect(mutation.saveRules).toEqual([expect.objectContaining({ id: created.id, eventType: "raid" })]);
    expect(mutation.saveRuleMetadata).toEqual([
      expect.objectContaining({ ruleId: created.id, reviewState: "needs-review" })
    ]);
    expect(mutation.saveDocuments).toHaveLength(1);
    const document = mutation.saveDocuments![0]!;
    expect(alertEditorDocumentSchema.parse(document)).toEqual(document);
    expect(document.layers).toEqual([]);
    expect(document.targetProfiles.every((profile) => profile.layerLayouts.length === 0)).toBe(true);
  });

  it.each([
    [["reward-one"]],
    [["reward-first", "reward-second", "reward-third"]]
  ])("atomically creates a disabled shared reward alert for %j in first-selected order", async (rewardIds) => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const commit = vi.spyOn(fixture.mutationStore, "commit");

    const created = await fixture.service.createAlert(starter!.id, alertCreateInputSchema.parse({
      eventType: "channel_point_redemption",
      name: "Shared rewards",
      channelPointRewardSelection: { mode: "selected", rewardIds }
    }));

    expect(commit).toHaveBeenCalledOnce();
    const mutation = commit.mock.calls[0]![0];
    const rewardCondition = [{
      field: "channelPointReward",
      operator: "oneOf",
      value: rewardIds
    }];
    expect(mutation.saveRules).toEqual([
      expect.objectContaining({
        id: created.id,
        eventType: "channel_point_redemption",
        enabled: false,
        conditions: rewardCondition,
        variants: [expect.objectContaining({ enabled: false })]
      })
    ]);
    expect(mutation.saveRuleMetadata).toEqual([
      expect.objectContaining({ ruleId: created.id, reviewState: "needs-review" })
    ]);
    expect(mutation.saveDocuments).toEqual([
      expect.objectContaining({ id: created.id, conditions: rewardCondition })
    ]);
  });

  it.each([
    ["an omitted legacy selection", {}],
    ["explicit catch-all mode", { channelPointRewardSelection: { mode: "all" } }]
  ])("creates a condition-free redemption alert for %s", async (_label, selectionInput) => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const commit = vi.spyOn(fixture.mutationStore, "commit");

    const created = await fixture.service.createAlert(starter!.id, alertCreateInputSchema.parse({
      eventType: "channel_point_redemption",
      name: "Every reward",
      ...selectionInput
    }));

    expect(commit.mock.calls[0]![0]).toMatchObject({
      saveRules: [expect.objectContaining({ id: created.id, conditions: [] })],
      saveDocuments: [expect.objectContaining({ id: created.id, conditions: [] })]
    });
  });

  it("creates a selected-reward alert with an empty design", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const commit = vi.spyOn(fixture.mutationStore, "commit");

    const created = await fixture.service.createAlert(starter!.id, alertCreateInputSchema.parse({
      eventType: "channel_point_redemption",
      name: "Bold rewards",
      channelPointRewardSelection: { mode: "selected", rewardIds: ["reward-bold"] }
    }));

    const mutation = commit.mock.calls[0]![0];
    expect(mutation.saveRules).toEqual([
      expect.objectContaining({
        id: created.id,
        conditions: [{ field: "channelPointReward", operator: "oneOf", value: ["reward-bold"] }]
      })
    ]);
    expect(mutation.saveDocuments).toEqual([
      expect.objectContaining({
        id: created.id,
        conditions: [{ field: "channelPointReward", operator: "oneOf", value: ["reward-bold"] }],
        layers: [],
        targetProfiles: [
          expect.objectContaining({ id: "landscape", layerLayouts: [] }),
          expect.objectContaining({ id: "vertical", layerLayouts: [] })
        ]
      })
    ]);
  });

  it("persists empty documents for every first-run starter alert", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const detail = await fixture.service.getSet(starter!.id);

    for (const alert of detail.inventory) {
      const document = await fixture.documents.find(alert.id);
      expect(alertEditorDocumentSchema.parse(document)).toEqual(document);
      expect(document).toMatchObject({
        enabled: false,
        layers: [],
        targetProfiles: [
          expect.objectContaining({ id: "landscape", reviewState: "needs-review", layerLayouts: [] }),
          expect.objectContaining({ id: "vertical", reviewState: "needs-review", layerLayouts: [] })
        ]
      });
    }
  });

  it("seeds the complete first-run starter aggregate in one atomic commit", async () => {
    const fixture = createFixture();
    const commit = vi.spyOn(fixture.mutationStore, "commit");
    const expectedEventTypes = ["follow", "raid", "subscription", "channel_point_redemption"] as const;

    await fixture.service.listSets();

    expect(commit).toHaveBeenCalledOnce();
    expect(commit).toHaveBeenCalledWith(expect.objectContaining({
      missingCollectionIds: [expect.any(String)],
      missingRuleIds: expect.arrayContaining([expect.any(String)]),
      saveCollections: [expect.objectContaining({ name: "Default", enabled: true })],
      saveSetMetadata: [expect.objectContaining({ starter: true, starterReviewState: "pending" })],
      saveRules: expect.arrayContaining(expectedEventTypes.map((eventType) => expect.objectContaining({ eventType }))),
      saveRuleMetadata: expect.arrayContaining(expectedEventTypes.map(() => expect.objectContaining({ reviewState: "needs-review" }))),
      saveDocuments: expect.arrayContaining(expectedEventTypes.map(() => expect.objectContaining({ layers: [] })))
    }));
    const mutation = commit.mock.calls[0]![0];
    expect(mutation.missingRuleIds).toHaveLength(expectedEventTypes.length);
    expect(mutation.saveRules).toHaveLength(expectedEventTypes.length);
    expect(mutation.saveRuleMetadata).toHaveLength(expectedEventTypes.length);
    expect(mutation.saveDocuments).toHaveLength(expectedEventTypes.length);
  });

  it("creates every canonical event without expanding the starter set", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();

    for (const eventType of canonicalAlertEventTypes) {
      const created = await fixture.service.createAlert(starter!.id, alertCreateInputSchema.parse({
        eventType,
        name: `Alert for ${eventType}`
      }));
      expect(created).toMatchObject({ eventType, enabled: false, reviewState: "needs-review" });
    }

    expect((await fixture.service.getSet(starter!.id)).inventory).toHaveLength(canonicalAlertEventTypes.length + 4);
  });

  it("keeps save and activation distinct and atomically replaces the active set", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const duplicate = await fixture.service.duplicateSet(starter!.id, { name: "Winter" });
    const duplicateDetail = await fixture.service.getSet(duplicate.id);
    await fixture.service.setAlertEnabled(duplicateDetail.inventory[0]!.id, true);
    await makeAlertProfilePlayable(fixture, duplicateDetail.inventory[0]!.id);

    expect((await fixture.service.getSet(duplicate.id)).overview.active).toBe(false);
    const result = await fixture.service.activateSet(duplicate.id, false);

    expect(result.replacedSetId).toBe(starter!.id);
    expect(result.activeSet.id).toBe(duplicate.id);
    expect((await fixture.service.getSet(starter!.id)).overview.active).toBe(false);
  });

  it("copies editor documents with duplicated sets and removes them with the set", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const sourceDetail = await fixture.service.getSet(starter!.id);
    const sourceAlert = sourceDetail.inventory[0]!;
    const editorDocument = applyAlertStarterTheme(
      await fixture.documents.find(sourceAlert.id) ?? await fixture.alertEditorService.getDocument(sourceAlert.id),
      "clean-signal"
    );
    await fixture.documents.save({
      ...editorDocument,
      layers: editorDocument.layers.map((layer) =>
        layer.type === "text" ? { ...layer, template: "Copied set design" } : layer
      )
    });

    const duplicate = await fixture.service.duplicateSet(starter!.id, { name: "Winter" });
    const duplicatedDetail = await fixture.service.getSet(duplicate.id);
    const copiedAlert = duplicatedDetail.inventory.find((row) => row.eventType === sourceAlert.eventType)!;

    await expect(fixture.documents.find(copiedAlert.id)).resolves.toMatchObject({
      id: copiedAlert.id,
      setId: duplicate.id,
      enabled: false,
      layers: expect.arrayContaining([
        expect.objectContaining({ type: "text", name: "Message", template: "Copied set design" })
      ]),
      targetProfiles: expect.arrayContaining([expect.objectContaining({ reviewState: "needs-review" })])
    });

    await fixture.service.deleteSet(duplicate.id);
    await expect(fixture.documents.find(copiedAlert.id)).resolves.toBeNull();
  });

  it("blocks activation when a set has no enabled alerts", async () => {
    const fixture = createFixture();
    const invalid = await fixture.service.createSet({ name: "Empty" });

    await expect(fixture.service.activateSet(invalid.id, false)).rejects.toBeInstanceOf(AlertSetActivationBlockedError);
  });

  it("keeps canonical alerts compatible when Streamer.bot is the active event source", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();

    const starterDetail = await fixture.service.getSet(starter!.id);
    await fixture.service.setAlertEnabled(starterDetail.inventory[0]!.id, true);
    const seasonal = await fixture.service.duplicateSet(starter!.id, { name: "Seasonal" });
    const seasonalDetail = await fixture.service.getSet(seasonal.id);
    await fixture.service.setAlertEnabled(seasonalDetail.inventory[0]!.id, true);
    await makeAlertProfilePlayable(fixture, seasonalDetail.inventory[0]!.id);

    expect((await fixture.service.getSet(seasonal.id)).overview.validationIssues).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "PROVIDER_KIND_MISMATCH" })])
    );
    await expect(fixture.service.activateSet(seasonal.id, false)).resolves.toMatchObject({
      activeSet: { id: seasonal.id }
    });
  });

  it("renames a set in one aggregate commit guarded by the stored set, keeping which set is active", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const spare = await fixture.service.createSet({ name: "Spare" });
    const commit = vi.spyOn(fixture.mutationStore, "commit");

    const renamedActive = await fixture.service.renameSet(starter!.id, { name: "Everyday" });
    const renamedSpare = await fixture.service.renameSet(spare.id, { name: "Holiday" });

    expect(commit).toHaveBeenCalledTimes(2);
    expect(commit).toHaveBeenNthCalledWith(1, {
      expectedCollections: [{ id: starter!.id, name: "Default", enabled: true }],
      saveCollections: [{ id: starter!.id, name: "Everyday", enabled: true }]
    });
    expect(commit).toHaveBeenNthCalledWith(2, {
      expectedCollections: [{ id: spare.id, name: "Spare", enabled: false }],
      saveCollections: [{ id: spare.id, name: "Holiday", enabled: false }]
    });
    expect(renamedActive).toMatchObject({ id: starter!.id, name: "Everyday", active: true });
    expect(renamedSpare).toMatchObject({ id: spare.id, name: "Holiday", active: false });
    expect(await fixture.alertRepository.listCollections()).toEqual(expect.arrayContaining([
      { id: starter!.id, name: "Everyday", enabled: true },
      { id: spare.id, name: "Holiday", enabled: false }
    ]));
  });

  it("rejects renaming to another set's name or renaming a missing set without committing", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const spare = await fixture.service.createSet({ name: "Spare" });
    const commit = vi.spyOn(fixture.mutationStore, "commit");

    await expect(fixture.service.renameSet(spare.id, { name: "default" })).rejects.toBeInstanceOf(AlertSetNameConflictError);
    await expect(fixture.service.renameSet("missing-set", { name: "Anything" })).rejects.toBeInstanceOf(AlertSetNotFoundError);
    expect(commit).not.toHaveBeenCalled();
    expect((await fixture.service.getSet(starter!.id)).overview.name).toBe("Default");
  });

  it("creates the active starter set before a set created as the first alert call", async () => {
    const fixture = createFixture();

    const created = await fixture.service.createSet({ name: "First" });
    const sets = await fixture.service.listSets();

    expect(created).toMatchObject({ name: "First", active: false });
    expect(sets.map((set) => ({ name: set.name, active: set.active, starter: set.starter }))).toEqual(expect.arrayContaining([
      { name: "Default", active: true, starter: true },
      { name: "First", active: false, starter: false }
    ]));
    expect(sets).toHaveLength(2);
    expect((await fixture.alertRepository.listCollections()).filter((collection) => collection.enabled)).toHaveLength(1);
  });

  it("rejects a first set named like the starter, because the starter is created first", async () => {
    const fixture = createFixture();

    await expect(fixture.service.createSet({ name: "default" })).rejects.toBeInstanceOf(AlertSetNameConflictError);
    expect((await fixture.service.listSets()).map((set) => ({ name: set.name, active: set.active, starter: set.starter })))
      .toEqual([{ name: "Default", active: true, starter: true }]);
  });

  it("blocks deleting the active set or the only remaining set", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();

    await expect(fixture.service.deleteSet(starter!.id)).rejects.toBeInstanceOf(AlertSetDeleteBlockedError);

    const spare = await fixture.service.createSet({ name: "Spare" });
    await expect(fixture.service.deleteSet(starter!.id)).rejects.toBeInstanceOf(AlertSetDeleteBlockedError);
    await expect(fixture.service.deleteSet(spare.id)).resolves.toBeUndefined();
  });

  it("creates variations from the default and flattens them beneath it", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const initial = await fixture.service.getSet(starter!.id);
    const defaultAlert = initial.inventory[0]!;

    const variation = await fixture.service.createAlertVariation(defaultAlert.id, { name: "VIP follower" });
    const rule = (await fixture.alertRepository.listRules()).find((candidate) => candidate.id === defaultAlert.id)!;
    await fixture.alertRepository.saveRule({
      ...rule,
      conditions: [{ field: "actor.isFollower", operator: "equals", value: true }],
      variants: rule.variants.map((candidate) => candidate.id === variation.id
        ? {
            ...candidate,
            conditions: [{ field: "actor.displayName", operator: "includes", value: "VIP" }],
            weight: 4,
            priority: 7
          }
        : candidate)
    });
    const detail = await fixture.service.getSet(starter!.id);

    expect(variation).toMatchObject({
      parentAlertId: defaultAlert.id,
      kind: "variation",
      name: "VIP follower",
      enabled: false,
      reviewState: "needs-review"
    });
    const eventRows = detail.inventory.filter((row) => row.id === defaultAlert.id || row.parentAlertId === defaultAlert.id);
    expect(eventRows.map((row) => ({ id: row.id, parentAlertId: row.parentAlertId, kind: row.kind }))).toEqual([
      { id: defaultAlert.id, parentAlertId: null, kind: "default" },
      { id: variation.id, parentAlertId: defaultAlert.id, kind: "variation" }
    ]);
    expect(eventRows[0]).toMatchObject({
      conditions: [{ field: "actor.isFollower", operator: "equals", value: true }],
      weight: 1,
      priority: null
    });
    expect(eventRows[1]).toMatchObject({
      conditions: [{ field: "actor.displayName", operator: "includes", value: "VIP" }],
      weight: 4,
      priority: 7
    });
    await expect(fixture.documents.find(variation.id)).resolves.toMatchObject({
      id: variation.id,
      parentAlertId: defaultAlert.id,
      kind: "variation",
      name: "VIP follower",
      enabled: false,
      targetProfiles: [
        expect.objectContaining({ id: "landscape", enabled: false, reviewState: "needs-review" }),
        expect.objectContaining({ id: "vertical", enabled: false, reviewState: "needs-review" })
      ]
    });
  });

  it("rejects duplicate sibling variation names and generates unique copy names", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const defaultAlert = (await fixture.service.getSet(starter!.id)).inventory[0]!;
    const variation = await fixture.service.createAlertVariation(defaultAlert.id, { name: "VIP follower" });

    await expect(
      fixture.service.createAlertVariation(defaultAlert.id, { name: "vip FOLLOWER" })
    ).rejects.toBeInstanceOf(AlertVariationNameConflictError);
    const firstCopy = await fixture.service.duplicateManagedAlert(variation.id);
    const secondCopy = await fixture.service.duplicateManagedAlert(variation.id);
    expect([firstCopy.name, secondCopy.name]).toEqual(["VIP follower copy", "VIP follower copy 2"]);
  });

  it("toggles one variation and derives rule enablement from all variants", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const defaultAlert = (await fixture.service.getSet(starter!.id)).inventory[0]!;
    const variation = await fixture.service.createAlertVariation(defaultAlert.id, { name: "VIP follower" });

    await fixture.service.setAlertEnabled(variation.id, true);
    let rule = (await fixture.alertService.listRules()).find((candidate) => candidate.id === defaultAlert.id)!;
    expect(rule.enabled).toBe(true);
    expect(rule.variants.map((candidate) => candidate.enabled)).toEqual([false, true]);
    await expect(fixture.documents.find(variation.id)).resolves.toMatchObject({ enabled: true });

    await fixture.service.setAlertEnabled(variation.id, false);
    rule = (await fixture.alertService.listRules()).find((candidate) => candidate.id === defaultAlert.id)!;
    expect(rule.enabled).toBe(false);
    expect(rule.variants.map((candidate) => candidate.enabled)).toEqual([false, false]);
    await expect(fixture.documents.find(variation.id)).resolves.toMatchObject({ enabled: false });
  });

  it("duplicates defaults and variations disabled for review", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const defaultAlert = (await fixture.service.getSet(starter!.id)).inventory[0]!;
    const variation = await fixture.service.createAlertVariation(defaultAlert.id, { name: "VIP follower" });
    const sourceDocument = applyAlertStarterTheme((await fixture.documents.find(variation.id))!, "clean-signal");
    await fixture.documents.save({
      ...sourceDocument,
      layers: [
        ...sourceDocument.layers,
        {
          id: "layer-shape",
          name: "VIP badge",
          type: "shape",
          visible: true,
          order: sourceDocument.layers.length,
          fill: "#663399CC",
          animation: sourceDocument.layers[0]!.animation
        }
      ],
      targetProfiles: sourceDocument.targetProfiles.map((profile) => ({
        ...profile,
        layerLayouts: [
          ...profile.layerLayouts,
          { layerId: "layer-shape", x: 120, y: 240, width: 480, height: 160, zIndex: sourceDocument.layers.length }
        ]
      })) as AlertEditorDocument["targetProfiles"]
    });

    const variationCopy = await fixture.service.duplicateManagedAlert(variation.id);
    const defaultCopy = await fixture.service.duplicateManagedAlert(defaultAlert.id);

    expect(variationCopy).toMatchObject({
      parentAlertId: defaultAlert.id,
      kind: "variation",
      enabled: false,
      reviewState: "needs-review"
    });
    expect(defaultCopy).toMatchObject({ parentAlertId: null, kind: "default", enabled: false, reviewState: "needs-review" });
    expect(defaultCopy.id).not.toBe(defaultAlert.id);
    await expect(fixture.documents.find(variationCopy.id)).resolves.toMatchObject({
      id: variationCopy.id,
      enabled: false,
      layers: expect.arrayContaining([
        expect.objectContaining({ type: "shape", name: "VIP badge", fill: "#663399CC" })
      ]),
      targetProfiles: [
        expect.objectContaining({
          enabled: false,
          reviewState: "needs-review",
          layerLayouts: expect.arrayContaining([
            expect.objectContaining({ layerId: "layer-shape", x: 120, y: 240, width: 480, height: 160 })
          ])
        }),
        expect.objectContaining({ enabled: false, reviewState: "needs-review" })
      ]
    });
  });

  it("resets a variation to its default design and deletes only the selected variation", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const defaultAlert = (await fixture.service.getSet(starter!.id)).inventory[0]!;
    const variation = await fixture.service.createAlertVariation(defaultAlert.id, { name: "VIP follower" });
    const rule = (await fixture.alertService.listRules()).find((candidate) => candidate.id === defaultAlert.id)!;
    const selected = rule.variants.find((candidate) => candidate.id === variation.id)!;
    await fixture.alertRepository.saveRule({
      ...rule,
      variants: rule.variants.map((candidate) => candidate.id === selected.id ? { ...selected, textTemplate: "Custom variation" } : candidate)
    });

    const reset = await fixture.service.resetManagedAlert(variation.id, false);
    expect(reset.previewText).toBe(rule.variants[0]!.textTemplate);

    await fixture.service.deleteManagedAlert(variation.id, false);
    const afterDelete = (await fixture.alertService.listRules()).find((candidate) => candidate.id === defaultAlert.id)!;
    expect(afterDelete.variants.map((candidate) => candidate.id)).toEqual([rule.variants[0]!.id]);
    await expect(fixture.documents.find(variation.id)).resolves.toBeNull();
  });

  it("resets a default alert to a schema-valid empty document", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const created = await fixture.service.createAlert(starter!.id, alertCreateInputSchema.parse({
      eventType: "raid",
      name: "Customized raid"
    }));

    const stored = await fixture.documents.find(created.id);
    await fixture.documents.save(applyAlertStarterTheme(stored!, "bold-pop"));

    await fixture.service.resetManagedAlert(created.id, false);

    const resetDocument = await fixture.documents.find(created.id);
    expect(alertEditorDocumentSchema.parse(resetDocument)).toEqual(resetDocument);
    expect(resetDocument?.layers).toEqual([]);
    expect(resetDocument?.targetProfiles.every((profile) => profile.layerLayouts.length === 0)).toBe(true);
  });

  it("requires confirmation before resetting or deleting enabled active output", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const defaultAlert = (await fixture.service.getSet(starter!.id)).inventory[0]!;
    await fixture.service.setAlertEnabled(defaultAlert.id, true);

    await expect(fixture.service.resetManagedAlert(defaultAlert.id, false)).rejects.toBeInstanceOf(
      AlertManagedLiveImpactConfirmationRequiredError
    );
    await expect(fixture.service.deleteManagedAlert(defaultAlert.id, false)).rejects.toBeInstanceOf(
      AlertManagedLiveImpactConfirmationRequiredError
    );
    await expect(fixture.service.deleteManagedAlert(defaultAlert.id, true)).resolves.toBeUndefined();
    expect((await fixture.alertService.listRules()).some((candidate) => candidate.id === defaultAlert.id)).toBe(false);
  });

  it("requires confirmation before deleting a default whose variation is live", async () => {
    const fixture = createFixture();
    const [starter] = await fixture.service.listSets();
    const defaultAlert = (await fixture.service.getSet(starter!.id)).inventory[0]!;
    const variation = await fixture.service.createAlertVariation(defaultAlert.id, { name: "VIP follower" });
    await fixture.service.setAlertEnabled(variation.id, true);

    await expect(fixture.service.deleteManagedAlert(defaultAlert.id, false)).rejects.toBeInstanceOf(
      AlertManagedLiveImpactConfirmationRequiredError
    );
  });
});

function createFixture(options: { readonly subscribed?: (identity: ExternalAlertIdentity) => boolean } = {}) {
  const alertRepository = new InMemoryAlertRepository();
  let nextId = 0;
  const generateId = (kind: "collection" | "rule" | "variant") => `${kind}-${(nextId += 1)}`;
  const alertService = new DefaultAlertService({ repository: alertRepository });
  const metadataRepository = new InMemoryAlertSetMetadataRepository(alertRepository);
  const documents = new InMemoryAlertEditorDocumentRepository();
  const mutationStore = createInMemoryMutationStore(alertRepository, metadataRepository, documents);
  const alertEditorService = new AlertEditorService({
    documents,
    rules: alertRepository,
    metadata: metadataRepository,
    hasConnectedOutput: async () => true,
    enqueueTest: async () => undefined,
    moderationService: new DefaultModerationService(),
    generateId: () => `editor-${(nextId += 1)}`,
    generateReferenceId: () => `reference-${(nextId += 1)}`,
    saveAtomically(input) {
      mutationStore.commit({
        expectedRules: [input.expectedRule],
        saveRules: [input.rule],
        saveRuleMetadata: [input.metadata],
        saveDocuments: [input.document]
      });
      return Promise.resolve(input.document);
    }
  });
  const service = new AlertSetManagementService({
    alertService,
    metadataRepository,
    documents,
    getEditorDocument: (editorId) => alertEditorService.getDocument(editorId),
    generateId,
    mutationStore,
    ...(options.subscribed === undefined ? {} : { isExternalIdentitySubscribed: async (identity: ExternalAlertIdentity) => options.subscribed!(identity) }),
    listBrowserSources: async () => [
      {
        id: "module:alerts:landscape:live",
        targetProfileId: "landscape",
        purpose: "live",
        connectionState: "connected",
        lastConnectedAt: "2026-07-15T12:00:00.000Z",
        keyId: "key-landscape",
        url: "http://127.0.0.1/overlay/modules/alerts/live/ovl_landscape?profile=landscape",
        copyableUrlStatus: "available"
      },
      {
        id: "module:alerts:vertical:live",
        targetProfileId: "vertical",
        purpose: "live",
        connectionState: "never-connected",
        lastConnectedAt: null,
        keyId: null,
        url: null,
        copyableUrlStatus: "create-required"
      }
    ]
  });
  return { alertRepository, alertService, metadataRepository, documents, alertEditorService, mutationStore, service };
}

async function makeAlertProfilePlayable(
  fixture: ReturnType<typeof createFixture>,
  alertId: string,
  profileId: "landscape" | "vertical" = "landscape"
): Promise<void> {
  const document = (await fixture.documents.find(alertId))!;
  await fixture.documents.save({
    ...document,
    targetProfiles: document.targetProfiles.map((profile) => profile.id === profileId
      ? { ...profile, enabled: true, reviewState: "ready" as const }
      : profile)
  });
}

function createInMemoryMutationStore(
  alerts: InMemoryAlertRepository,
  metadata: InMemoryAlertSetMetadataRepository,
  documents: InMemoryAlertEditorDocumentRepository
): AlertAggregateMutationStore {
  return {
    commit(mutation: AlertAggregateMutation) {
      for (const collection of mutation.saveCollections ?? []) void alerts.saveCollection(collection);
      for (const item of mutation.saveSetMetadata ?? []) void metadata.saveSet(item);
      for (const rule of mutation.saveRules ?? []) void alerts.saveRule(rule);
      for (const item of mutation.saveRuleMetadata ?? []) void metadata.saveRule(item);
      for (const document of mutation.saveDocuments ?? []) void documents.save(document);
      for (const id of mutation.deleteDocumentIds ?? []) void documents.delete(id);
      for (const id of mutation.deleteRuleMetadataIds ?? []) void metadata.deleteRule(id);
      for (const id of mutation.deleteRuleIds ?? []) void alerts.deleteRule(id);
      for (const id of mutation.deleteSetMetadataIds ?? []) void metadata.deleteSet(id);
      for (const id of mutation.deleteCollectionIds ?? []) void alerts.deleteCollection(id);
    }
  };
}

class InMemoryAlertEditorDocumentRepository implements AlertEditorDocumentRepository {
  readonly #documents = new Map<string, AlertEditorDocument>();

  async find(editorId: string): Promise<AlertEditorDocument | null> {
    return structuredClone(this.#documents.get(editorId) ?? null);
  }

  async findMany(editorIds: readonly string[]): Promise<ReadonlyMap<string, AlertEditorDocument>> {
    return new Map(editorIds.flatMap((editorId) => {
      const document = this.#documents.get(editorId);
      return document === undefined ? [] : [[editorId, structuredClone(document)]];
    }));
  }

  async save(document: AlertEditorDocument): Promise<AlertEditorDocument> {
    this.#documents.set(document.id, structuredClone(document));
    return document;
  }

  async delete(editorId: string): Promise<void> {
    this.#documents.delete(editorId);
  }
}

class InMemoryAlertRepository implements AlertRepository {
  readonly #collections = new Map<string, AlertCollection>();
  readonly #rules = new Map<string, AlertRule>();

  async saveCollection(collection: AlertCollection): Promise<AlertCollection> {
    if (collection.enabled) {
      for (const [id, existing] of this.#collections) {
        if (id !== collection.id && existing.enabled) {
          this.#collections.set(id, { ...existing, enabled: false });
        }
      }
    }
    this.#collections.set(collection.id, structuredClone(collection));
    return collection;
  }

  async findCollectionById(collectionId: string): Promise<AlertCollection | null> {
    return this.#collections.get(collectionId) ?? null;
  }

  async listCollections(): Promise<readonly AlertCollection[]> {
    return Array.from(this.#collections.values());
  }

  async deleteCollection(collectionId: string): Promise<void> {
    this.#collections.delete(collectionId);
  }

  async saveRule(rule: AlertRule): Promise<AlertRule> {
    this.#rules.set(rule.id, structuredClone(rule));
    return rule;
  }

  async findRuleById(ruleId: string): Promise<AlertRule | null> {
    return this.#rules.get(ruleId) ?? null;
  }

  async listRules(): Promise<readonly AlertRule[]> {
    return Array.from(this.#rules.values());
  }

  async listActiveRules(input: { readonly eventType?: AlertRule["eventType"] } = {}): Promise<readonly AlertRule[]> {
    const enabledCollectionIds = new Set(
      Array.from(this.#collections.values()).filter((collection) => collection.enabled).map((collection) => collection.id)
    );
    return (await this.listRules()).filter((rule) =>
      rule.enabled &&
      (input.eventType === undefined || rule.eventType === input.eventType) &&
      rule.collectionIds.some((collectionId) => enabledCollectionIds.has(collectionId))
    );
  }

  async deleteRule(ruleId: string): Promise<void> {
    this.#rules.delete(ruleId);
  }
}

class InMemoryAlertSetMetadataRepository implements AlertSetMetadataRepository {
  readonly #setMetadata = new Map<string, AlertSetMetadata>();
  readonly #ruleMetadata = new Map<string, AlertRuleManagementMetadata>();
  readonly #alerts: InMemoryAlertRepository;

  constructor(alerts: InMemoryAlertRepository) {
    this.#alerts = alerts;
  }

  async findSet(setId: string): Promise<AlertSetMetadata | null> {
    return this.#setMetadata.get(setId) ?? null;
  }

  async findSets(setIds: readonly string[]): Promise<ReadonlyMap<string, AlertSetMetadata>> {
    return new Map(setIds.flatMap((setId) => {
      const metadata = this.#setMetadata.get(setId);
      return metadata === undefined ? [] : [[setId, metadata]];
    }));
  }

  async saveSet(metadata: AlertSetMetadata): Promise<AlertSetMetadata> {
    this.#setMetadata.set(metadata.setId, metadata);
    return metadata;
  }

  async deleteSet(setId: string): Promise<void> {
    this.#setMetadata.delete(setId);
  }

  async findRule(ruleId: string): Promise<AlertRuleManagementMetadata | null> {
    return this.#ruleMetadata.get(ruleId) ?? null;
  }

  async findRules(ruleIds: readonly string[]): Promise<ReadonlyMap<string, AlertRuleManagementMetadata>> {
    return new Map(ruleIds.flatMap((ruleId) => {
      const metadata = this.#ruleMetadata.get(ruleId);
      return metadata === undefined ? [] : [[ruleId, metadata]];
    }));
  }

  async saveRule(metadata: AlertRuleManagementMetadata): Promise<AlertRuleManagementMetadata> {
    this.#ruleMetadata.set(metadata.ruleId, metadata);
    return metadata;
  }

  async deleteRule(ruleId: string): Promise<void> {
    this.#ruleMetadata.delete(ruleId);
  }

  async activateSet(setId: string): Promise<string | null> {
    const collections = await this.#alerts.listCollections();
    const replaced = collections.find((collection) => collection.enabled)?.id ?? null;
    const target = collections.find((collection) => collection.id === setId);
    if (target === undefined) throw new Error(`Alert collection "${setId}" was not found`);
    await this.#alerts.saveCollection({ ...target, enabled: true });
    return replaced === setId ? null : replaced;
  }
}
