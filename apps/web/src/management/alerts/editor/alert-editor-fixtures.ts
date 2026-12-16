import {
  compatibilityAlertTextBoxStyle,
  compatibilityAlertTextStyle,
  type AlertEditorDocument,
  type AlertSetDetail,
  type AlertVariationAuthoringContext
} from "@stream-jams/core";

/** Test documents shared by the page and rule tests. */

export function editorDocument(): AlertEditorDocument {
  return { schemaVersion: 1,
    id: "alert-follow",
    setId: "set-default",
    providerKind: "twitch",
    eventType: "follow",
    kind: "default",
    parentAlertId: null,
    name: "New follower",
    enabled: true,
    conditions: [],
    variantConditions: [],
    weight: 1,
    priority: null,
    cooldownSeconds: 0,
    rulePriority: 0,
    durationMs: 5_000,
    outputs: { browserSource: true, deviceRouteIds: [] },
    layers: [
      {
        id: "layer-text",
        name: "Message",
        type: "text",
        visible: true,
        order: 0,
        template: "Thanks, {userName}!",
        textStyle: structuredClone(compatibilityAlertTextStyle),
        boxStyle: structuredClone(compatibilityAlertTextBoxStyle),
        animation: { mode: "preset", entrance: "fade", exit: "fade", durationMs: 300, delayMs: 0, easing: "ease-out" }
      },
      {
        id: "layer-image",
        name: "Celebration",
        type: "image",
        visible: true,
        order: 1,
        assetId: "asset-celebration",
        animation: { mode: "preset", entrance: "scale", exit: "fade", durationMs: 300, delayMs: 0, easing: "ease-out" }
      }
    ],
    targetProfiles: [
      {
        id: "landscape",
        enabled: true,
        reviewState: "ready",
        layerLayouts: [
          { layerId: "layer-text", x: 610, y: 720, width: 700, height: 160, zIndex: 0 },
          { layerId: "layer-image", x: 710, y: 220, width: 500, height: 420, zIndex: 1 }
        ]
      },
      {
        id: "vertical",
        enabled: false,
        reviewState: "needs-review",
        layerLayouts: [
          { layerId: "layer-text", x: 190, y: 1180, width: 700, height: 160, zIndex: 0 },
          { layerId: "layer-image", x: 290, y: 520, width: 500, height: 420, zIndex: 1 }
        ]
      }
    ],
    samplePayloads: [
      { id: "normal", label: "Normal example", kind: "built-in", payload: { userName: "James" } },
      { id: "edge", label: "Long-content example", kind: "built-in", payload: { userName: "A-Very-Long-Display-Name" } }
    ]
  };
}

export function alertSetDetail(active = true): AlertSetDetail {
  return {
    overview: {
      id: "set-default",
      name: "Everyday alerts",
      active,
      starter: false,
      starterReviewState: "complete",
      enabledAlertCount: 2,
      profileUsage: [
        { id: "landscape", enabledAlertCount: 2, playableAlertCount: 2, blockerCount: 0, warningCount: 0 },
        { id: "vertical", enabledAlertCount: 0, playableAlertCount: 0, blockerCount: 0, warningCount: 1 }
      ],
      validationIssues: [],
      outputs: []
    },
    inventory: [
      { id: "alert-follow", setId: "set-default", providerKind: "twitch", eventType: "follow", parentAlertId: null, name: "New follower", kind: "default", enabled: true, conditions: [], weight: 1, priority: null, reviewState: "ready", targetProfileIds: ["landscape"], previewText: "Follow preview" },
      { id: "alert-raid", setId: "set-default", providerKind: "twitch", eventType: "raid", parentAlertId: null, name: "New raid", kind: "default", enabled: true, conditions: [], weight: 1, priority: null, reviewState: "ready", targetProfileIds: ["landscape"], previewText: "Raid preview" }
    ],
    browserSources: []
  };
}

export function raidVariationDocument(
  overrides: Partial<AlertEditorDocument> & Pick<AlertEditorDocument, "id" | "name">
): AlertEditorDocument {
  return {
    ...editorDocument(),
    eventType: "raid",
    kind: "variation",
    parentAlertId: "alert-raid",
    enabled: true,
    conditions: [],
    variantConditions: [],
    weight: 1,
    priority: 5,
    samplePayloads: [{
      id: "normal",
      label: "Normal raid",
      kind: "built-in",
      payload: { userName: "Raider", raidViewers: 50, amount: 50 }
    }],
    ...overrides
  };
}

export function variationCandidate(
  editorId: string,
  name: string,
  overrides: Partial<AlertVariationAuthoringContext["candidates"][number]> = {}
): AlertVariationAuthoringContext["candidates"][number] {
  return {
    editorId,
    variantId: `${editorId}-resolver`,
    kind: "variation",
    name,
    enabled: true,
    conditions: [],
    weight: 1,
    priority: 5,
    ...overrides
  };
}

export function variationContext(
  document: AlertEditorDocument,
  siblings: readonly AlertVariationAuthoringContext["candidates"][number][] = []
): AlertVariationAuthoringContext {
  const ruleId = document.kind === "default" ? document.id : document.parentAlertId!;
  const defaultCandidate = {
    editorId: ruleId,
    variantId: `${ruleId}-default-resolver`,
    kind: "default" as const,
    name: document.kind === "default" ? document.name : "Default",
    enabled: document.kind === "default" ? document.enabled : true,
    conditions: [],
    weight: document.kind === "default" ? document.weight : 1,
    priority: document.kind === "default" ? document.priority : null
  };
  const selectedCandidate = document.kind === "default" ? [] : [{
    editorId: document.id,
    variantId: `${document.id}-resolver`,
    kind: "variation" as const,
    name: document.name,
    enabled: document.enabled,
    conditions: document.variantConditions,
    weight: document.weight,
    priority: document.priority
  }];
  return {
    ruleId,
    eventType: document.eventType,
    candidates: [defaultCandidate, ...selectedCandidate, ...siblings]
  };
}
