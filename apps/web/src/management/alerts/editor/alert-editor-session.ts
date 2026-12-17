import {
  buildAlertPriorityGroups,
  type ActionableManagementError,
  type AlertEditorDocument,
  type AlertPriorityGroup,
  type AlertSetDetail,
  type AlertVariationAuthoringContext,
  type RegisteredProviderView
} from "@stream-jams/core";
import { actionableError } from "../../foundation/actionable-error.js";
import type { ManagementToastNotice } from "../../foundation/ManagementToast.js";
import type { ManagementApi } from "../../management-api.js";
import type { DirtyNavigationSaveResult } from "../../navigation/dirty-navigation.js";
import {
  affectedProfileIds,
  affectedProfileLabelsForEditor,
  applyActiveTtsProvider,
  assertValidVariationContext,
  completeAlertEditorSave,
  hasAudioOutputImpact,
  hasEnabledTts,
  isLiveImpactConfirmationRequired,
  missingActiveTtsProviderError,
  priorityAssignmentsForEditor,
  updateVariationContextAfterSave,
  type ReportableActionError
} from "./alert-editor-rules.js";
import {
  applyEditorUpdate,
  applyPriorityGroupUpdate,
  createEditorState,
  isEditorDirty,
  redoEditorUpdate,
  revertEditorChanges,
  undoEditorUpdate,
  type AlertEditorState
} from "./editor-state.js";

export type AlertEditorSessionApi = Pick<
  ManagementApi,
  "getAlertEditorDocument" | "getAlertVariationAuthoringContext" | "getAlertSet" | "listRegisteredProviders" | "saveAlertEditorDocument"
>;

/** What the live review shows. Captured when the review opens, so it can't change underneath it. */
export interface AlertEditorSaveReview {
  readonly serverMessage: string | null;
  readonly profileLabels: readonly string[];
  /** Saved and draft outputs when the save changes audio output, else null. */
  readonly audioOutputs: readonly [AlertEditorDocument["outputs"], AlertEditorDocument["outputs"]] | null;
  readonly error: ReportableActionError | null;
}

export interface AlertEditorSessionSnapshot {
  readonly editor: AlertEditorState | null;
  /** The document as first loaded; a new value means a new alert was opened. */
  readonly loadedDocument: AlertEditorDocument | null;
  readonly variationContext: AlertVariationAuthoringContext | null;
  readonly setDetail: AlertSetDetail | null;
  readonly loadedSetId: string | undefined;
  readonly loadError: ActionableManagementError | null;
  readonly ttsProviders: readonly RegisteredProviderView[];
  readonly ttsProvidersLoaded: boolean;
  readonly ttsProviderError: ActionableManagementError | null;
  /** idle → checking → reviewing → saving → idle. `review` stays set while a reviewed save runs. */
  readonly savePhase: "idle" | "checking" | "reviewing" | "saving";
  readonly review: AlertEditorSaveReview | null;
  /** A save, test send or design copy holds the editor's one-operation lock. */
  readonly busy: boolean;
}

export interface AlertEditorSessionOptions {
  readonly api: AlertEditorSessionApi;
  readonly alertId: string;
  /** The reason the draft can't be saved now (an invalid condition or style), or null. */
  readonly getDraftError: (document: AlertEditorDocument) => string | null;
  /** Records a failure for Diagnostics and returns it for display. */
  readonly recordError: (error: ReportableActionError) => ReportableActionError;
  /** A failure for the page to show (it records it). */
  readonly onError: (error: ReportableActionError) => void;
  readonly onNotice: (notice: ManagementToastNotice) => void;
  /** The server accepted a save and the draft was updated. */
  readonly onSaved: () => void;
}

const leaveNextStep = "Review the selected profile and highlighted fields, then try Save and leave again.";
const saveNextStep = "Review the selected profile and highlighted fields, then try again.";
const saveInProgress = "Another save is in progress. Finish or cancel it, then choose Save and leave again.";
const reviewCancelled = "The live review was cancelled, so nothing was saved. Choose Save and leave to review again, or Cancel to keep editing.";

const emptySnapshot: AlertEditorSessionSnapshot = {
  editor: null,
  loadedDocument: null,
  variationContext: null,
  setDetail: null,
  loadedSetId: undefined,
  loadError: null,
  ttsProviders: [],
  ttsProvidersLoaded: false,
  ttsProviderError: null,
  savePhase: "idle",
  review: null,
  busy: false
};

/** Owns one open alert: loading, the draft and its history, and saving with a live review. React only renders the snapshot. */
export class AlertEditorSession {
  #snapshot = emptySnapshot;
  /** Bumped by start and stop, so an answer for an earlier run is dropped. */
  #run = 0;
  #started = false;
  #leave: ((result: DirtyNavigationSaveResult) => void) | null = null;
  readonly #listeners = new Set<() => void>();

  constructor(private readonly options: AlertEditorSessionOptions) {}

  readonly getSnapshot = (): AlertEditorSessionSnapshot => this.#snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  /** Loads the alert and returns the function that ends this run; the session can then start again. */
  start(): () => void {
    const run = ++this.#run;
    this.#started = true;
    this.#publish(emptySnapshot);
    void this.#load(run);
    return () => {
      if (this.#run !== run) return;
      this.#run += 1;
      this.#started = false;
      this.#settleLeave({ saved: false, error: saveInProgress });
    };
  }

  /** False once the alert was closed; late work for it must not touch the page. */
  get active(): boolean {
    return this.#started;
  }

  update(update: (document: AlertEditorDocument) => AlertEditorDocument): void {
    this.#edit((editor) => applyEditorUpdate(editor, update));
  }

  updatePriorityGroups(update: (groups: readonly AlertPriorityGroup[]) => readonly AlertPriorityGroup[]): void {
    this.#edit((editor) => applyPriorityGroupUpdate(editor, update));
  }

  undo(): boolean {
    return this.#edit(undoEditorUpdate);
  }

  redo(): boolean {
    return this.#edit(redoEditorUpdate);
  }

  discard(): void {
    this.#edit(revertEditorChanges);
  }

  /** Runs a test send or design copy under the lock a save also takes. Returns false, without running it, when the lock is held. */
  async runExclusive(task: () => Promise<void>): Promise<boolean> {
    if (!this.#started || this.#snapshot.busy || this.#snapshot.savePhase !== "idle") return false;
    const run = this.#run;
    this.#set({ busy: true });
    try {
      await task();
    } finally {
      if (this.#run === run) this.#set({ busy: false });
    }
    return true;
  }

  /** The page's Save. Ignored while another save, test send or design copy runs. */
  requestSave(): void {
    if (!this.#canBegin()) return;
    void this.#begin();
  }

  /** Save and leave. Resolves once the draft is saved, or says why it wasn't. */
  saveForNavigation(): Promise<DirtyNavigationSaveResult> {
    if (!this.#canBegin()) return Promise.resolve({ saved: false, error: saveInProgress });
    return new Promise((resolve) => {
      this.#leave = resolve;
      void this.#begin();
    });
  }

  readonly confirmReview = (): void => {
    const { review, savePhase, editor } = this.#snapshot;
    if (savePhase !== "reviewing" || review === null || editor === null) return;
    const blocked = this.#blockedReason(editor.document);
    if (blocked === null) {
      void this.#send(true, review);
    } else if (this.#leave !== null) {
      this.#set({ savePhase: "idle", review: null });
      this.#settleLeave({ saved: false, error: this.options.recordError(actionableError(new Error(blocked.reason), "The alert was not saved", leaveNextStep)) });
    } else {
      // The page is behind the review, so the reason has to be shown here.
      this.#set({ review: { ...review, error: this.options.recordError(blocked.missingTts
        ? missingActiveTtsProviderError()
        : actionableError(new Error(blocked.reason), "The alert was not saved", "Cancel, correct the highlighted field, then save again.")) } });
    }
  };

  readonly cancelReview = (): void => {
    if (this.#snapshot.savePhase !== "reviewing") return;
    this.#set({ savePhase: "idle", review: null });
    this.#settleLeave({ saved: false, error: reviewCancelled });
  };

  readonly dismissReviewError = (): void => {
    const { review } = this.#snapshot;
    if (review !== null) this.#set({ review: { ...review, error: null } });
  };

  #canBegin(): boolean {
    const { editor, variationContext, savePhase, busy } = this.#snapshot;
    return this.#started && savePhase === "idle" && !busy && editor !== null && variationContext !== null;
  }

  async #begin(): Promise<void> {
    const run = this.#run;
    const editor = this.#snapshot.editor!;
    this.#set({ savePhase: "checking" });
    let needsReview: boolean;
    try {
      needsReview = await this.#setIsLive(editor);
    } catch (cause) {
      if (this.#run !== run) return;
      this.#set({ savePhase: "idle" });
      if (this.#leave !== null) this.#settleLeave({ saved: false, error: this.options.recordError(actionableError(cause, "The alert was not saved", leaveNextStep)) });
      else this.options.onError(actionableError(cause, "The alert set status could not be checked", "Confirm the local service is running, then try saving again."));
      return;
    }
    if (this.#run !== run) return;
    if (needsReview) {
      this.#set({ savePhase: "reviewing", review: this.#review(null) });
      return;
    }
    // Without a review, the save sends the draft as it was when Save was pressed; later edits stay unsaved.
    const blocked = this.#blockedReason(editor.document);
    if (blocked !== null) {
      this.#set({ savePhase: "idle" });
      if (this.#leave !== null) this.#settleLeave({ saved: false, error: this.options.recordError(actionableError(new Error(blocked.reason), "The alert was not saved", leaveNextStep)) });
      else if (blocked.missingTts) this.options.onError(missingActiveTtsProviderError());
      // An invalid draft already shows its correction on the page, where Save is disabled.
      return;
    }
    await this.#send(false, null, editor);
  }

  /** Whether the draft can change live output in a set that is active right now. */
  async #setIsLive(editor: AlertEditorState): Promise<boolean> {
    const { setDetail, variationContext } = this.#snapshot;
    if (!isEditorDirty(editor) || (affectedProfileIds(editor, setDetail, variationContext).length === 0 && !hasAudioOutputImpact(editor))) return false;
    const run = this.#run;
    const latest = await this.options.api.getAlertSet(editor.document.setId);
    if (this.#run === run) this.#set({ setDetail: latest });
    return latest.overview.active;
  }

  async #send(confirmLiveImpact: boolean, review: AlertEditorSaveReview | null, editor: AlertEditorState = this.#snapshot.editor!): Promise<void> {
    const run = this.#run;
    const { api, alertId } = this.options;
    const context = this.#snapshot.variationContext!;
    const provider = this.#activeTtsProvider();
    const sourceDocument = editor.document;
    const sourcePriorityGroups = editor.priorityGroups;
    const submitted = applyActiveTtsProvider(sourceDocument, provider);
    let saved: AlertEditorDocument;
    let assignments: ReturnType<typeof priorityAssignmentsForEditor>;
    this.#set({ savePhase: "saving", busy: true, review: review === null ? null : { ...review, error: null } });
    try {
      assignments = priorityAssignmentsForEditor(editor, context);
      saved = assignments === undefined
        ? await api.saveAlertEditorDocument(alertId, submitted, confirmLiveImpact)
        : await api.saveAlertEditorDocument(alertId, submitted, confirmLiveImpact, assignments);
    } catch (cause) {
      if (this.#run !== run) return;
      if (!confirmLiveImpact && isLiveImpactConfirmationRequired(cause)) {
        this.#set({ savePhase: "reviewing", busy: false, review: this.#review(cause instanceof Error ? cause.message : "The server requires live-impact confirmation.") });
        return;
      }
      if (this.#leave !== null) {
        this.#set({ savePhase: "idle", busy: false, review: null });
        this.#settleLeave({ saved: false, error: this.options.recordError(actionableError(cause, "The alert was not saved", leaveNextStep)) });
      } else if (review !== null) {
        this.#set({ savePhase: "reviewing", busy: false, review: { ...review, error: this.options.recordError(actionableError(cause, "The alert was not saved", saveNextStep)) } });
      } else {
        this.#set({ savePhase: "idle", busy: false });
        this.options.onError(actionableError(cause, "The alert was not saved", saveNextStep));
      }
      return;
    }
    if (this.#run !== run) return;
    const current = this.#snapshot;
    this.#set({
      editor: current.editor === null ? null : completeAlertEditorSave(current.editor, sourceDocument, sourcePriorityGroups, saved),
      variationContext: current.variationContext === null ? null : updateVariationContextAfterSave(current.variationContext, saved, assignments ?? [])
    });
    this.options.onSaved();
    try {
      const setDetail = await api.getAlertSet(saved.setId);
      if (this.#run !== run) return;
      this.#set({ setDetail });
      this.options.onNotice({ tone: "success", message: "Alert saved." });
    } catch (cause) {
      if (this.#run !== run) return;
      this.#set({ setDetail: null });
      this.options.onError(actionableError(cause, "Alert saved, but readiness could not be refreshed", "Reload the editor to confirm the latest set validation and activation status."));
      this.options.onNotice({ tone: "warning", message: "Alert saved; readiness is unconfirmed." });
    }
    this.#set({ savePhase: "idle", busy: false, review: null });
    this.#settleLeave(true);
  }

  #review(serverMessage: string | null): AlertEditorSaveReview {
    const { editor, setDetail, variationContext } = this.#snapshot;
    return {
      serverMessage,
      profileLabels: affectedProfileLabelsForEditor(editor!, setDetail, variationContext),
      audioOutputs: hasAudioOutputImpact(editor!) ? [editor!.savedDocument.outputs, editor!.document.outputs] : null,
      error: null
    };
  }

  #blockedReason(document: AlertEditorDocument): { readonly reason: string; readonly missingTts: boolean } | null {
    const draftError = this.options.getDraftError(document);
    if (draftError !== null) return { reason: draftError, missingTts: false };
    if (hasEnabledTts(document) && this.#activeTtsProvider() === null) {
      return { reason: "An active TTS provider is required before enabled TTS layers can be saved.", missingTts: true };
    }
    return null;
  }

  #activeTtsProvider(): RegisteredProviderView | null {
    return this.#snapshot.ttsProviders.find((provider) => provider.active) ?? null;
  }

  async #load(run: number): Promise<void> {
    const { api, alertId } = this.options;
    void api.listRegisteredProviders("tts").then((ttsProviders) => {
      if (this.#run === run) this.#set({ ttsProviders, ttsProvidersLoaded: true });
    }).catch((cause: unknown) => {
      if (this.#run === run) this.#set({
        ttsProvidersLoaded: true,
        ttsProviderError: actionableError(cause, "TTS providers could not be loaded", "Open TTS providers to review the active connection, then reload the editor.")
      });
    });
    try {
      const documentRequest = api.getAlertEditorDocument(alertId);
      const [document, context] = await Promise.all([documentRequest, api.getAlertVariationAuthoringContext(alertId)]);
      if (this.#run !== run) return;
      this.#set({ loadedSetId: document.setId });
      assertValidVariationContext(document, context);
      const setDetail = await api.getAlertSet(document.setId);
      if (this.#run !== run) return;
      const priorityGroups = buildAlertPriorityGroups(context.candidates
        .filter((candidate) => candidate.kind === "variation")
        .map((candidate) => ({
          id: candidate.editorId,
          enabled: candidate.enabled,
          conditions: candidate.conditions,
          weight: candidate.weight,
          priority: candidate.priority
        })));
      this.#set({ editor: createEditorState(document, priorityGroups), loadedDocument: document, variationContext: context, setDetail });
    } catch (cause) {
      if (this.#run === run) this.#set({ loadError: actionableError(cause, "The alert editor could not be opened", "Return to Alerts and choose the alert again.") });
    }
  }

  #edit(change: (editor: AlertEditorState) => AlertEditorState): boolean {
    const { editor } = this.#snapshot;
    if (!this.#started || editor === null) return false;
    const next = change(editor);
    if (next === editor) return false;
    this.#set({ editor: next });
    return true;
  }

  #settleLeave(result: DirtyNavigationSaveResult): void {
    const leave = this.#leave;
    this.#leave = null;
    leave?.(result);
  }

  #set(change: Partial<AlertEditorSessionSnapshot>): void {
    this.#publish({ ...this.#snapshot, ...change });
  }

  #publish(next: AlertEditorSessionSnapshot): void {
    this.#snapshot = next;
    for (const listener of this.#listeners) listener();
  }
}
