import type { AlertEditorDocument, AlertSetDetail } from "@stream-jams/core";
import { describe, expect, it } from "vitest";
import {
  alertSetDetail,
  editorDocument,
  raidVariationDocument,
  variationCandidate,
  variationContext
} from "./alert-editor-fixtures.js";
import {
  affectedProfileLabelsForEditor,
  completeAlertEditorSave,
  evaluateAlertEditorDraftSample,
  priorityAssignmentsForEditor
} from "./alert-editor-rules.js";
import {
  applyEditorUpdate,
  applyPriorityGroupUpdate,
  createEditorState,
  isEditorDirty,
  undoEditorUpdate
} from "./editor-state.js";

describe("alert editor rules", () => {
  it("builds complete assignments only for changed groups and maps editor IDs to resolver variant IDs", () => {
    const selected: AlertEditorDocument = {
      ...editorDocument(),
      id: "variant-editor-high",
      parentAlertId: "alert-raid",
      kind: "variation",
      eventType: "raid",
      priority: 9
    };
    const context = variationContext(selected, [{
      editorId: "variant-editor-low",
      variantId: "variant-resolver-low",
      kind: "variation",
      name: "Low",
      enabled: true,
      conditions: [],
      weight: 1,
      priority: 3
    }]);
    const initialGroups = [
      { variationIds: ["variant-editor-high"] },
      { variationIds: ["variant-editor-low"] }
    ] as const;
    const initial = createEditorState(selected, initialGroups);

    expect(priorityAssignmentsForEditor(initial, context)).toBeUndefined();

    const changed = applyPriorityGroupUpdate(initial, (groups) => [groups[1]!, groups[0]!]);
    expect(priorityAssignmentsForEditor(changed, context)).toEqual([
      { variationId: "variant-resolver-low", priority: 2 },
      { variationId: "variant-editor-high-resolver", priority: 1 }
    ]);

    const sameMembership = createEditorState(selected, [{
      variationIds: ["variant-editor-high", "variant-editor-low"]
    }]);
    const reorderedMembership = applyPriorityGroupUpdate(sameMembership, () => [{
      variationIds: ["variant-editor-low", "variant-editor-high"]
    }]);
    expect(reorderedMembership).toBe(sameMembership);
    expect(priorityAssignmentsForEditor(reorderedMembership, context)).toBeUndefined();
  });

  it("excludes disabled sibling profiles from a group-only dirty draft impact", () => {
    const selected: AlertEditorDocument = {
      ...editorDocument(),
      id: "variant-editor-high",
      parentAlertId: "alert-raid",
      kind: "variation",
      eventType: "raid"
    };
    const context = variationContext(selected, [{
      editorId: "variant-editor-low",
      variantId: "variant-resolver-low",
      kind: "variation",
      name: "Low",
      enabled: true,
      conditions: [],
      weight: 1,
      priority: 3
    }]);
    const changed = applyPriorityGroupUpdate(
      createEditorState(selected, [
        { variationIds: ["variant-editor-high"] },
        { variationIds: ["variant-editor-low"] }
      ]),
      (groups) => [groups[1]!, groups[0]!]
    );
    const detail = alertSetDetail(true);
    const siblingDetail: AlertSetDetail = {
      ...detail,
      inventory: [
        ...detail.inventory,
        { id: "variant-editor-high", setId: "set-default", providerKind: "twitch", eventType: "raid", parentAlertId: "alert-raid", name: "High", kind: "variation", enabled: true, conditions: [], weight: 1, priority: 3, reviewState: "ready", targetProfileIds: ["landscape"], previewText: "High" },
        { id: "variant-editor-low", setId: "set-default", providerKind: "twitch", eventType: "raid", parentAlertId: "alert-raid", name: "Low", kind: "variation", enabled: false, conditions: [], weight: 1, priority: 3, reviewState: "ready", targetProfileIds: ["vertical"], previewText: "Low" }
      ]
    };

    expect(affectedProfileLabelsForEditor(changed, siblingDetail, context)).toEqual(["Landscape"]);

    const disabledSelected = applyPriorityGroupUpdate(
      createEditorState({ ...selected, enabled: false }, [
        { variationIds: ["variant-editor-high"] },
        { variationIds: ["variant-editor-low"] }
      ]),
      (groups) => [groups[1]!, groups[0]!]
    );
    const noEnabledCandidates: AlertSetDetail = {
      ...detail,
      inventory: [
        { id: "alert-raid", setId: "set-default", providerKind: "twitch", eventType: "raid", parentAlertId: null, name: "Default", kind: "default", enabled: false, conditions: [], weight: 1, priority: null, reviewState: "ready", targetProfileIds: ["landscape"], previewText: "Default" },
        { id: "variant-editor-high", setId: "set-default", providerKind: "twitch", eventType: "raid", parentAlertId: "alert-raid", name: "High", kind: "variation", enabled: true, conditions: [], weight: 1, priority: 3, reviewState: "ready", targetProfileIds: ["landscape"], previewText: "High" },
        { id: "variant-editor-low", setId: "set-default", providerKind: "twitch", eventType: "raid", parentAlertId: "alert-raid", name: "Low", kind: "variation", enabled: false, conditions: [], weight: 1, priority: 3, reviewState: "ready", targetProfileIds: ["vertical"], previewText: "Low" }
      ]
    };
    expect(affectedProfileLabelsForEditor(disabledSelected, noEnabledCandidates, context)).toEqual([]);
  });

  it("includes enabled sibling target profiles when a disabled variation changes shared rule settings", () => {
    const selected = raidVariationDocument({
      id: "variant-editor-disabled",
      name: "Disabled variation",
      enabled: false
    });
    const context = variationContext(selected, [
      variationCandidate("variant-editor-vertical", "Vertical sibling")
    ]);
    const changed = applyEditorUpdate(
      createEditorState(selected, [
        { variationIds: ["variant-editor-disabled", "variant-editor-vertical"] }
      ]),
      (document) => ({ ...document, cooldownSeconds: 15 })
    );
    const detail: AlertSetDetail = {
      ...alertSetDetail(true),
      inventory: [
        { id: "alert-raid", setId: "set-default", providerKind: "twitch", eventType: "raid", parentAlertId: null, name: "Default", kind: "default", enabled: true, conditions: [], weight: 1, priority: null, reviewState: "ready", targetProfileIds: ["landscape"], previewText: "Default" },
        { id: "variant-editor-disabled", setId: "set-default", providerKind: "twitch", eventType: "raid", parentAlertId: "alert-raid", name: "Disabled variation", kind: "variation", enabled: false, conditions: [], weight: 1, priority: null, reviewState: "ready", targetProfileIds: ["landscape"], previewText: "Disabled" },
        { id: "variant-editor-vertical", setId: "set-default", providerKind: "twitch", eventType: "raid", parentAlertId: "alert-raid", name: "Vertical sibling", kind: "variation", enabled: true, conditions: [], weight: 1, priority: null, reviewState: "ready", targetProfileIds: ["vertical"], previewText: "Vertical" }
      ]
    };

    expect(affectedProfileLabelsForEditor(changed, detail, context)).toEqual(["Landscape", "Vertical"]);
  });

  it("preserves document and group edits made while an earlier save is pending", () => {
    const selected = editorDocument();
    const initialGroups = [
      { variationIds: ["variant-high"] },
      { variationIds: ["variant-low"] }
    ] as const;
    const submitted = applyPriorityGroupUpdate(
      createEditorState(selected, initialGroups),
      (groups) => [groups[1]!, groups[0]!]
    );
    const pending = applyPriorityGroupUpdate(
      { ...submitted, document: { ...submitted.document, name: "Newer local edit" } },
      (groups) => [{ variationIds: [...groups[0]!.variationIds, "variant-new"] }, groups[1]!]
    );
    const savedDocument = { ...selected, name: "Saved response" };

    const completed = completeAlertEditorSave(
      pending,
      submitted.document,
      submitted.priorityGroups,
      savedDocument
    );

    expect(completed.document.name).toBe("Newer local edit");
    expect(completed.priorityGroups[0]?.variationIds).toContain("variant-new");
    expect(completed.savedDocument).toBe(savedDocument);
    expect(completed.savedPriorityGroups).toBe(submitted.priorityGroups);
  });

  it("settles unchanged groups while preserving a document-only edit made during save", () => {
    const selected = editorDocument();
    const initial = createEditorState(selected, [{ variationIds: ["variant-high"] }]);
    const submitted = applyEditorUpdate(initial, (document) => ({ ...document, name: "Submitted" }));
    const pending = applyEditorUpdate(submitted, (document) => ({ ...document, name: "Newer local edit" }));
    const savedDocument = { ...submitted.document, name: "Saved response" };

    const completed = completeAlertEditorSave(
      pending,
      submitted.document,
      submitted.priorityGroups,
      savedDocument
    );

    expect(completed.document.name).toBe("Newer local edit");
    expect(completed.savedDocument).toBe(savedDocument);
    expect(completed.priorityGroups).toBe(submitted.priorityGroups);
    expect(completed.savedPriorityGroups).toBe(submitted.priorityGroups);
    expect(completed.past).toBe(pending.past);
    expect(isEditorDirty(completed)).toBe(true);
    expect(undoEditorUpdate(completed).document).toBe(submitted.document);
    // The server's answer differs from what was submitted here, so the submitted step is Unsaved.
    expect(isEditorDirty(undoEditorUpdate(completed))).toBe(true);
    expect(undoEditorUpdate(undoEditorUpdate(completed)).document).toBe(selected);
  });

  it("treats a draft edited during the save and put back to what was submitted as saved", () => {
    const initial = createEditorState(editorDocument(), [{ variationIds: ["variant-high"] }]);
    const submitted = applyEditorUpdate(initial, (document) => ({ ...document, name: "Submitted" }));
    const edited = applyEditorUpdate(submitted, (document) => ({ ...document, name: "Newer local edit" }));
    const putBack = applyEditorUpdate(edited, (document) => ({ ...document, name: "Submitted" }));
    const savedDocument = { ...submitted.document, name: "Saved response" };

    const completed = completeAlertEditorSave(putBack, submitted.document, [{ variationIds: ["variant-high"] }], savedDocument);

    expect(completed.document).toBe(savedDocument);
    expect(completed.past).toEqual([]);
    expect(isEditorDirty(completed)).toBe(false);
  });

  it("settles the saved document while preserving a group-only edit made during save", () => {
    const selected = editorDocument();
    const initial = createEditorState(selected, [
      { variationIds: ["variant-high"] },
      { variationIds: ["variant-low"] }
    ]);
    const submitted = applyEditorUpdate(initial, (document) => ({ ...document, name: "Submitted" }));
    const pending = applyPriorityGroupUpdate(submitted, (groups) => [groups[1]!, groups[0]!]);
    const savedDocument = { ...submitted.document, name: "Saved response" };

    const completed = completeAlertEditorSave(
      pending,
      submitted.document,
      submitted.priorityGroups,
      savedDocument
    );

    expect(completed.document).toBe(savedDocument);
    expect(completed.savedDocument).toBe(savedDocument);
    expect(completed.priorityGroups).toBe(pending.priorityGroups);
    expect(completed.savedPriorityGroups).toBe(submitted.priorityGroups);
    expect(completed.past).toBe(pending.past);
    expect(isEditorDirty(completed)).toBe(true);
    expect(undoEditorUpdate(completed).priorityGroups).toBe(submitted.priorityGroups);
  });

  it("evaluates the current selected draft with normalized group assignments and resolver IDs", () => {
    const selected: AlertEditorDocument = {
      ...editorDocument(),
      id: "variant-editor-high",
      parentAlertId: "alert-raid",
      kind: "variation",
      eventType: "raid",
      enabled: true,
      variantConditions: [{ field: "raidViewers", operator: "min", value: 20 }],
      weight: 4,
      priority: 9
    };
    const context = variationContext(selected, [{
      editorId: "variant-editor-low",
      variantId: "variant-resolver-low",
      kind: "variation",
      name: "Low",
      enabled: true,
      conditions: [],
      weight: 1,
      priority: 3
    }]);
    const editor = applyPriorityGroupUpdate(
      createEditorState(selected, [
        { variationIds: ["variant-editor-high"] },
        { variationIds: ["variant-editor-low"] }
      ]),
      (groups) => [groups[1]!, groups[0]!]
    );

    const evaluation = evaluateAlertEditorDraftSample(editor, context, {
      userName: "Raider",
      raidViewers: 25,
      amount: 25
    });

    expect(evaluation).toMatchObject({
      outcome: "weighted-candidates",
      highestEligiblePriority: 2,
      candidates: [
        { id: "alert-raid-default-resolver", inHighestEligibleGroup: false },
        { id: "variant-editor-high-resolver", conditionsMatch: true, inHighestEligibleGroup: false },
        { id: "variant-resolver-low", conditionsMatch: true, inHighestEligibleGroup: true }
      ]
    });
  });

  it("uses the selected document provider when a built-in sample omits the event source", () => {
    const selected = raidVariationDocument({
      id: "variant-streamerbot",
      name: "Streamer.bot raid",
      providerKind: "streamerbot",
      conditions: [{ field: "ingestProvider", operator: "equals", value: "streamerbot" }]
    });

    const evaluation = evaluateAlertEditorDraftSample(
      createEditorState(selected, [{ variationIds: [selected.id] }]),
      variationContext(selected),
      { userName: "Raider", raidViewers: 50, amount: 50 }
    );

    expect(evaluation.ruleMatches).toBe(true);
    expect(evaluation.outcome).toBe("weighted-candidates");
  });
});
