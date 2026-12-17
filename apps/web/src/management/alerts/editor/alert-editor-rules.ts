import {
  alertTextBoxStyleSchema,
  alertTextStyleSchema,
  areAlertPriorityGroupsEqual,
  createNormalizedAlertSampleEvent,
  evaluateAlertVariationSample,
  getAlertEditorAffectedProfileIds,
  normalizeAlertPriorityGroups,
  resolveAlertAudio,
  rgbaColorSchema,
  type ActionableManagementError,
  type AlertEditorDocument,
  type AlertSetDetail,
  type AlertVariationAuthoringContext,
  type AlertVariationPriorityAssignment,
  type AlertVariationSampleEvaluation,
  type RegisteredProviderView,
  type TargetProfileId
} from "@stream-jams/core";
import { actionableError } from "../../foundation/actionable-error.js";
import { ManagementHttpError } from "../../management-http-client.js";
import { areAlertDocumentsEqual, arePriorityGroupsDirty, isEditorDirty, markEditorSaved, type AlertEditorState } from "./editor-state.js";

/** What a save sends, what it can change live, and how its answer joins the draft. No React. */

export function priorityAssignmentsForEditor(
  editor: AlertEditorState,
  context: AlertVariationAuthoringContext
): readonly AlertVariationPriorityAssignment[] | undefined {
  if (!arePriorityGroupsDirty(editor)) return undefined;
  const defaultCandidate = context.candidates.find((candidate) => candidate.kind === "default");
  if (defaultCandidate === undefined) throw new Error("Variation context is missing its default candidate.");
  const candidatesByEditorId = new Map(context.candidates.map((candidate) => [candidate.editorId, candidate]));
  return normalizeAlertPriorityGroups(editor.priorityGroups, defaultCandidate.priority ?? 0).map((assignment) => {
    const candidate = candidatesByEditorId.get(assignment.variationId);
    if (candidate?.kind !== "variation") {
      throw new Error(`Priority group contains unknown variation editor ID ${assignment.variationId}.`);
    }
    return { variationId: candidate.variantId, priority: assignment.priority };
  });
}

/**
 * Merges the server's answer into the draft. The draft is compared with what was submitted, not with
 * the answer, because a save can fill in values such as the active TTS provider.
 */
export function completeAlertEditorSave(
  current: AlertEditorState,
  submittedDocument: AlertEditorDocument,
  submittedPriorityGroups: AlertEditorState["priorityGroups"],
  savedDocument: AlertEditorDocument
): AlertEditorState {
  const documentSettled = areAlertDocumentsEqual(current.document, submittedDocument);
  const groupsSettled = areAlertPriorityGroupsEqual(current.priorityGroups, submittedPriorityGroups);
  if (documentSettled && groupsSettled) {
    return markEditorSaved({
      ...current,
      document: savedDocument,
      priorityGroups: submittedPriorityGroups
    });
  }
  // Edited during the save: only the saved baseline moves, so undo and redo keep working.
  return {
    ...current,
    document: documentSettled ? savedDocument : current.document,
    savedDocument,
    priorityGroups: groupsSettled ? submittedPriorityGroups : current.priorityGroups,
    savedPriorityGroups: submittedPriorityGroups
  };
}

export function evaluateAlertEditorDraftSample(
  editor: AlertEditorState,
  context: AlertVariationAuthoringContext,
  samplePayload: Record<string, unknown>
): AlertVariationSampleEvaluation {
  const assignments = priorityAssignmentsForEditor(editor, context) ?? [];
  const priorities = new Map(assignments.map((assignment) => [assignment.variationId, assignment.priority]));
  const candidates = context.candidates.map((candidate) => {
    const selected = candidate.editorId === editor.document.id;
    return {
      id: candidate.variantId,
      enabled: selected ? editor.document.enabled : candidate.enabled,
      conditions: selected && candidate.kind === "variation"
        ? editor.document.variantConditions
        : candidate.conditions,
      weight: selected ? editor.document.weight : candidate.weight,
      priority: priorities.get(candidate.variantId)
        ?? (selected ? editor.document.priority : candidate.priority)
    };
  });
  const defaultCandidate = context.candidates.find((candidate) => candidate.kind === "default");
  if (defaultCandidate === undefined) throw new Error("Variation context is missing its default candidate.");
  return evaluateAlertVariationSample({
    event: createNormalizedAlertSampleEvent({
      eventType: editor.document.eventType,
      ingestProvider: samplePayload.ingestProvider === "streamerbot"
        ? "streamerbot"
        : samplePayload.ingestProvider === "twitch"
          ? "twitch"
          : editor.document.providerKind === "streamerbot"
            ? "streamerbot"
            : "twitch",
      payload: samplePayload,
      id: "alert-editor-sample",
      occurredAt: "2000-01-01T00:00:00.000Z",
      externalIdentity: editor.document.externalIdentity
    }),
    ruleConditions: editor.document.conditions,
    candidates,
    defaultCandidateId: defaultCandidate.variantId
  });
}

export function updateVariationContextAfterSave(
  context: AlertVariationAuthoringContext,
  savedDocument: AlertEditorDocument,
  assignments: readonly AlertVariationPriorityAssignment[]
): AlertVariationAuthoringContext {
  const priorities = new Map(assignments.map((assignment) => [assignment.variationId, assignment.priority]));
  return {
    ...context,
    candidates: context.candidates.map((candidate) => {
      const selected = candidate.editorId === savedDocument.id;
      return {
        ...candidate,
        enabled: selected ? savedDocument.enabled : candidate.enabled,
        conditions: selected && candidate.kind === "variation" ? savedDocument.variantConditions : candidate.conditions,
        weight: selected ? savedDocument.weight : candidate.weight,
        priority: priorities.get(candidate.variantId)
          ?? (selected ? savedDocument.priority : candidate.priority)
      };
    })
  };
}

export function assertValidVariationContext(
  document: AlertEditorDocument,
  context: AlertVariationAuthoringContext
): void {
  const selected = context.candidates.find((candidate) => candidate.editorId === document.id);
  const expectedRuleId = document.kind === "default" ? document.id : document.parentAlertId;
  if (
    expectedRuleId === null
    || context.ruleId !== expectedRuleId
    || context.eventType !== document.eventType
    || selected?.kind !== document.kind
  ) {
    throw new Error("Alert variation context does not match the selected editor document.");
  }
}

export function hasLiveSaveImpact(
  editor: AlertEditorState,
  setDetail: AlertSetDetail | null,
  context: AlertVariationAuthoringContext | null
): boolean {
  if (setDetail?.overview.active !== true || !isEditorDirty(editor)) return false;
  return affectedProfileIds(editor, setDetail, context).length > 0 || hasAudioOutputImpact(editor);
}

export function hasAudioOutputImpact(editor: AlertEditorState): boolean {
  if (!editor.savedDocument.enabled && !editor.document.enabled) return false;
  if (JSON.stringify(editor.savedDocument.outputs) !== JSON.stringify(editor.document.outputs)) return true;
  const deviceState = (document: AlertEditorDocument) => {
    const audio = resolveAlertAudio(document);
    if (!document.enabled || audio === null || audio.outputs.deviceRouteIds.length === 0) return null;
    return { audio, conditions: document.conditions, variantConditions: document.variantConditions,
      weight: document.weight, priority: document.priority, cooldownSeconds: document.cooldownSeconds, rulePriority: document.rulePriority };
  };
  return JSON.stringify(deviceState(editor.savedDocument)) !== JSON.stringify(deviceState(editor.document));
}

export function affectedProfileIds(
  editor: AlertEditorState,
  setDetail: AlertSetDetail | null,
  context: AlertVariationAuthoringContext | null
): TargetProfileId[] {
  const profileIds = new Set(getAlertEditorAffectedProfileIds(editor.savedDocument, editor.document));
  if ((arePriorityGroupsDirty(editor) || areSharedRuleSettingsDirty(editor)) && context !== null) {
    const candidateEditorIds = new Set(context.candidates.map((candidate) => candidate.editorId));
    for (const alert of setDetail?.inventory ?? []) {
      if (!candidateEditorIds.has(alert.id)) continue;
      const enabled = alert.id === editor.document.id ? editor.document.enabled : alert.enabled;
      if (!enabled) continue;
      for (const targetProfileId of alert.targetProfileIds) profileIds.add(targetProfileId);
    }
  }
  return [...profileIds];
}

function areSharedRuleSettingsDirty(editor: AlertEditorState): boolean {
  const saved = editor.savedDocument;
  const candidate = editor.document;
  return saved.cooldownSeconds !== candidate.cooldownSeconds
    || saved.rulePriority !== candidate.rulePriority
    || JSON.stringify(saved.conditions) !== JSON.stringify(candidate.conditions);
}

export function isLiveImpactConfirmationRequired(cause: unknown): boolean {
  return cause instanceof ManagementHttpError
    && cause.code === "ALERT_EDITOR_LIVE_IMPACT_CONFIRMATION_REQUIRED";
}

export function affectedProfileLabelsForEditor(
  editor: AlertEditorState,
  setDetail: AlertSetDetail | null,
  context: AlertVariationAuthoringContext | null
): string[] {
  return affectedProfileIds(editor, setDetail, context).map(profileLabel);
}

export function profileLabel(profileId: TargetProfileId): string {
  return profileId === "landscape" ? "Landscape" : "Vertical";
}

export type ReportableActionError = ActionableManagementError & { readonly referenceId: string };

export function alertDocumentVisualStyleError(document: AlertEditorDocument): string | null {
  for (const layer of document.layers) {
    if (layer.type === "shape" && !rgbaColorSchema.safeParse(layer.fill).success) {
      return `${layer.name} has an invalid solid fill.`;
    }
    if (layer.type !== "text") continue;
    if (!alertTextStyleSchema.safeParse(layer.textStyle).success) {
      return `${layer.name} has invalid typography.`;
    }
    if (!alertTextBoxStyleSchema.safeParse(layer.boxStyle).success) {
      return `${layer.name} has invalid text box styling.`;
    }
  }
  return null;
}

export function hasEnabledTts(document: AlertEditorDocument): boolean {
  return document.layers.some((layer) => layer.type === "tts" && layer.enabled);
}

export function applyActiveTtsProvider(
  document: AlertEditorDocument,
  activeProvider: RegisteredProviderView | null
): AlertEditorDocument {
  if (activeProvider === null) return document;
  return {
    ...document,
    layers: document.layers.map((layer) => layer.type === "tts" && layer.enabled
      ? { ...layer, providerId: activeProvider.kind }
      : layer)
  };
}

export function missingActiveTtsProviderError(): ReportableActionError {
  return {
    ...actionableError(
      new Error("No active TTS provider is registered."),
      "Enabled TTS has no active provider",
      "Open TTS providers, validate a provider, and set it active before saving or sending TTS."
    ),
    correction: { label: "Open TTS providers", route: "/manage/tts-providers" }
  };
}
