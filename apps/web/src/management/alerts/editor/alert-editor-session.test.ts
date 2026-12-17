import type { AlertEditorDocument, AlertSetDetail, RegisteredProviderView } from "@stream-jams/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ManagementToastNotice } from "../../foundation/ManagementToast.js";
import { ManagementHttpError } from "../../management-http-client.js";
import { alertSetDetail, editorDocument, raidVariationDocument, variationCandidate, variationContext } from "./alert-editor-fixtures.js";
import type { ReportableActionError } from "./alert-editor-rules.js";
import { AlertEditorSession, type AlertEditorSessionApi } from "./alert-editor-session.js";
import { isEditorDirty } from "./editor-state.js";

const inProgress = "Another save is in progress. Finish or cancel it, then choose Save and leave again.";
const cancelled = "The live review was cancelled, so nothing was saved. Choose Save and leave to review again, or Cancel to keep editing.";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((accept, refuse) => { resolve = accept; reject = refuse; });
  return { promise, resolve, reject };
}

function setup(overrides: Partial<AlertEditorSessionApi> = {}, document: AlertEditorDocument = editorDocument()) {
  const api = {
    getAlertEditorDocument: vi.fn<AlertEditorSessionApi["getAlertEditorDocument"]>(async () => document),
    getAlertVariationAuthoringContext: vi.fn<AlertEditorSessionApi["getAlertVariationAuthoringContext"]>(async () => variationContext(document)),
    getAlertSet: vi.fn<AlertEditorSessionApi["getAlertSet"]>(async () => alertSetDetail(true)),
    listRegisteredProviders: vi.fn<AlertEditorSessionApi["listRegisteredProviders"]>(async () => []),
    saveAlertEditorDocument: vi.fn<AlertEditorSessionApi["saveAlertEditorDocument"]>(async (_alertId, saved) => saved)
  };
  // Assigned, not spread, so each member keeps its mock type; every override is a vi.fn.
  Object.assign(api, overrides);
  const seen = {
    errors: [] as ReportableActionError[],
    recorded: [] as ReportableActionError[],
    notices: [] as ManagementToastNotice[],
    saved: 0,
    draftError: null as string | null
  };
  const session = new AlertEditorSession({
    api,
    alertId: document.id,
    getDraftError: () => seen.draftError,
    recordError: (error) => { seen.recorded.push(error); return error; },
    onError: (error) => { seen.errors.push(error); },
    onNotice: (notice) => { seen.notices.push(notice); },
    onSaved: () => { seen.saved += 1; }
  });
  return { api, seen, session };
}

async function open(session: AlertEditorSession) {
  const stop = session.start();
  await vi.waitFor(() => expect(session.getSnapshot().editor).not.toBeNull());
  return stop;
}

function editTemplate(session: AlertEditorSession, template: string) {
  session.update((document) => ({
    ...document,
    layers: document.layers.map((layer) => layer.type === "text" ? { ...layer, template } : layer)
  }));
}

const phase = (session: AlertEditorSession) => session.getSnapshot().savePhase;
const untilPhase = (session: AlertEditorSession, expected: ReturnType<typeof phase>) => vi.waitFor(() => expect(phase(session)).toBe(expected));
const templateOf = (document: AlertEditorDocument) => document.layers.flatMap((layer) => layer.type === "text" ? [layer.template] : [])[0];

beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); });

describe("AlertEditorSession", () => {
  describe("loading", () => {
    it("publishes the draft, its set, priority groups and TTS providers", async () => {
      const selected = raidVariationDocument({ id: "variant-high", name: "High" });
      const provider = { id: "provider-one", kind: "speakerbot", active: true } as RegisteredProviderView;
      const { api, session } = setup({
        getAlertVariationAuthoringContext: vi.fn(async () => variationContext(selected, [variationCandidate("variant-low", "Low", { priority: 3 })])),
        listRegisteredProviders: vi.fn(async () => [provider])
      }, selected);
      const listener = vi.fn();
      session.subscribe(listener);
      expect(session.getSnapshot().editor).toBeNull();

      await open(session);

      const snapshot = session.getSnapshot();
      expect(snapshot.loadedDocument).toBe(selected);
      expect(snapshot.editor?.document).toBe(selected);
      expect(snapshot.editor?.priorityGroups).toEqual([{ variationIds: ["variant-high"] }, { variationIds: ["variant-low"] }]);
      expect(snapshot.setDetail?.overview.id).toBe("set-default");
      expect(snapshot.loadedSetId).toBe("set-default");
      expect(snapshot.ttsProviders).toEqual([provider]);
      expect(snapshot.ttsProvidersLoaded).toBe(true);
      expect(snapshot).toMatchObject({ savePhase: "idle", review: null, busy: false, loadError: null });
      expect(api.listRegisteredProviders).toHaveBeenCalledWith("tts");
      expect(listener).toHaveBeenCalled();
    });

    it("reports a failed load and keeps the set it found for the way back", async () => {
      const document = editorDocument();
      const { session } = setup({
        getAlertVariationAuthoringContext: vi.fn(async () => ({ ...variationContext(document), ruleId: "another-rule" }))
      });
      session.start();
      await vi.waitFor(() => expect(session.getSnapshot().loadError).not.toBeNull());

      expect(session.getSnapshot().loadError).toMatchObject({
        summary: "The alert editor could not be opened",
        cause: "Alert variation context does not match the selected editor document.",
        nextStep: "Return to Alerts and choose the alert again."
      });
      expect(session.getSnapshot().editor).toBeNull();
      expect(session.getSnapshot().loadedSetId).toBe("set-default");
    });

    it("reports TTS providers that could not be loaded without blocking the editor", async () => {
      const { session } = setup({ listRegisteredProviders: vi.fn(async () => { throw new Error("Provider storage failed."); }) });
      await open(session);
      await vi.waitFor(() => expect(session.getSnapshot().ttsProvidersLoaded).toBe(true));

      expect(session.getSnapshot().ttsProviderError).toMatchObject({ summary: "TTS providers could not be loaded", cause: "Provider storage failed." });
      expect(session.getSnapshot().ttsProviders).toEqual([]);
    });

    it("drops a load that answers after the alert was closed, and loads again when restarted", async () => {
      const first = deferred<AlertEditorDocument>();
      const getAlertEditorDocument = vi.fn<AlertEditorSessionApi["getAlertEditorDocument"]>().mockReturnValueOnce(first.promise).mockResolvedValue(editorDocument());
      const { session } = setup({ getAlertEditorDocument });
      const stop = session.start();
      stop();
      first.resolve(editorDocument());
      await first.promise;
      await Promise.resolve();
      expect(session.getSnapshot().editor).toBeNull();
      expect(session.active).toBe(false);

      await open(session);
      expect(session.active).toBe(true);
      expect(getAlertEditorDocument).toHaveBeenCalledTimes(2);
    });
  });

  describe("draft", () => {
    it("edits, undoes, redoes and reverts, and reports when nothing changed", async () => {
      const { session } = setup();
      await open(session);
      expect(session.undo()).toBe(false);
      expect(session.redo()).toBe(false);

      editTemplate(session, "First");
      editTemplate(session, "Second");
      expect(templateOf(session.getSnapshot().editor!.document)).toBe("Second");
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(true);

      expect(session.undo()).toBe(true);
      expect(templateOf(session.getSnapshot().editor!.document)).toBe("First");
      expect(session.redo()).toBe(true);
      expect(templateOf(session.getSnapshot().editor!.document)).toBe("Second");

      session.discard();
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(false);
      expect(session.getSnapshot().editor!.past).toEqual([]);

      const before = session.getSnapshot();
      session.update((document) => document);
      expect(session.getSnapshot()).toBe(before);
    });

    it("ignores edits once the alert was closed", async () => {
      const { session } = setup();
      const stop = await open(session);
      stop();
      editTemplate(session, "Too late");
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(false);
    });
  });

  describe("saving", () => {
    it("saves without a review or a status check when the draft cannot change live output", async () => {
      const { api, seen, session } = setup();
      await open(session);
      session.update((document) => ({ ...document, name: "Renamed" }));
      api.getAlertSet.mockClear();
      session.requestSave();
      await vi.waitFor(() => expect(seen.notices).toEqual([{ tone: "success", message: "Alert saved." }]));

      expect(api.saveAlertEditorDocument).toHaveBeenCalledExactlyOnceWith("alert-follow", expect.objectContaining({ name: "Renamed" }), false);
      expect(api.getAlertSet).toHaveBeenCalledExactlyOnceWith("set-default");
      expect(seen.saved).toBe(1);
      expect(seen.errors).toEqual([]);
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(false);
      expect(session.getSnapshot()).toMatchObject({ savePhase: "idle", busy: false, review: null });
    });

    it("checks the set's live status and saves without a review when it is not active", async () => {
      const check = deferred<AlertSetDetail>();
      const { api, session } = setup();
      await open(session);
      api.getAlertSet.mockReturnValueOnce(check.promise);
      editTemplate(session, "Not live");
      session.requestSave();
      expect(session.getSnapshot()).toMatchObject({ savePhase: "checking", busy: false });
      expect(api.saveAlertEditorDocument).not.toHaveBeenCalled();

      check.resolve(alertSetDetail(false));
      await vi.waitFor(() => expect(api.saveAlertEditorDocument).toHaveBeenCalledOnce());
      expect(api.saveAlertEditorDocument.mock.calls[0]![2]).toBe(false);
      await untilPhase(session, "idle");
    });

    it("opens a review for an active set, sends nothing when cancelled, and saves confirmed", async () => {
      const { api, session } = setup();
      await open(session);
      editTemplate(session, "Live edit");
      session.requestSave();
      await untilPhase(session, "reviewing");
      expect(session.getSnapshot().review).toEqual({ serverMessage: null, profileLabels: ["Landscape"], audioOutputs: null, error: null });
      expect(session.getSnapshot().busy).toBe(false);

      session.cancelReview();
      expect(session.getSnapshot()).toMatchObject({ savePhase: "idle", review: null });
      expect(api.saveAlertEditorDocument).not.toHaveBeenCalled();
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(true);

      session.requestSave();
      await untilPhase(session, "reviewing");
      session.confirmReview();
      await untilPhase(session, "idle");
      expect(api.saveAlertEditorDocument).toHaveBeenCalledExactlyOnceWith("alert-follow", expect.anything(), true);
      expect(templateOf(api.saveAlertEditorDocument.mock.calls[0]![1])).toBe("Live edit");
      expect(session.getSnapshot().review).toBeNull();
    });

    it("lists changed audio outputs in the review", async () => {
      const { session } = setup();
      await open(session);
      session.update((document) => ({ ...document, outputs: { browserSource: false, deviceRouteIds: ["route-one"] } }));
      session.requestSave();
      await untilPhase(session, "reviewing");

      expect(session.getSnapshot().review?.audioOutputs).toEqual([
        { browserSource: true, deviceRouteIds: [] },
        { browserSource: false, deviceRouteIds: ["route-one"] }
      ]);
    });

    it("keeps the review's profiles while the reviewed save and its status refresh run", async () => {
      const save = deferred<AlertEditorDocument>();
      const refresh = deferred<AlertSetDetail>();
      const { api, seen, session } = setup({ saveAlertEditorDocument: vi.fn(() => save.promise) });
      await open(session);
      editTemplate(session, "Live edit");
      session.requestSave();
      await untilPhase(session, "reviewing");
      api.getAlertSet.mockReturnValueOnce(refresh.promise);
      session.confirmReview();
      expect(session.getSnapshot()).toMatchObject({ savePhase: "saving", busy: true, review: { profileLabels: ["Landscape"] } });

      save.resolve(api.saveAlertEditorDocument.mock.calls[0]![1]);
      await vi.waitFor(() => expect(seen.saved).toBe(1));
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(false);
      expect(session.getSnapshot()).toMatchObject({ savePhase: "saving", busy: true, review: { profileLabels: ["Landscape"] } });

      refresh.resolve(alertSetDetail(true));
      await untilPhase(session, "idle");
      expect(session.getSnapshot()).toMatchObject({ busy: false, review: null });
    });

    it("turns a server request for confirmation into a review without an error", async () => {
      const { api, seen, session } = setup({ getAlertSet: vi.fn(async () => alertSetDetail(false)) });
      await open(session);
      api.saveAlertEditorDocument.mockRejectedValueOnce(new ManagementHttpError("Saving can change active live output for Stream mix.", "ALERT_EDITOR_LIVE_IMPACT_CONFIRMATION_REQUIRED", null));
      editTemplate(session, "Server review");
      session.requestSave();
      await untilPhase(session, "reviewing");

      expect(session.getSnapshot().review).toMatchObject({ serverMessage: "Saving can change active live output for Stream mix.", error: null });
      expect(session.getSnapshot().busy).toBe(false);
      expect(seen.errors).toEqual([]);
      expect(seen.recorded).toEqual([]);

      session.confirmReview();
      await untilPhase(session, "idle");
      expect(api.saveAlertEditorDocument.mock.calls.map((call) => call[2])).toEqual([false, true]);
      expect(api.saveAlertEditorDocument.mock.calls[1]![1]).toBe(api.saveAlertEditorDocument.mock.calls[0]![1]);
    });

    it("reviews and sends the newer draft when it was edited before the server asked for a review", async () => {
      const refused = deferred<AlertEditorDocument>();
      const { api, session } = setup({ getAlertSet: vi.fn(async () => alertSetDetail(false)) });
      await open(session);
      api.saveAlertEditorDocument.mockReturnValueOnce(refused.promise);
      editTemplate(session, "Sent first");
      session.requestSave();
      await untilPhase(session, "saving");
      editTemplate(session, "Edited later");
      session.update((document) => ({ ...document, outputs: { browserSource: false, deviceRouteIds: ["route-one"] } }));
      refused.reject(new ManagementHttpError("Saving can change active live output for Stream mix.", "ALERT_EDITOR_LIVE_IMPACT_CONFIRMATION_REQUIRED", null));
      await untilPhase(session, "reviewing");

      expect(session.getSnapshot().review?.audioOutputs?.[1]).toEqual({ browserSource: false, deviceRouteIds: ["route-one"] });

      session.confirmReview();
      await untilPhase(session, "idle");
      expect(api.saveAlertEditorDocument.mock.calls.map((call) => [templateOf(call[1]), call[2]])).toEqual([["Sent first", false], ["Edited later", true]]);
      expect(api.saveAlertEditorDocument.mock.calls[1]![1].outputs).toEqual({ browserSource: false, deviceRouteIds: ["route-one"] });
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(false);
    });

    it("ignores a second Save while the status check or the save is running", async () => {
      const check = deferred<AlertSetDetail>();
      const save = deferred<AlertEditorDocument>();
      const { api, session } = setup({ saveAlertEditorDocument: vi.fn(() => save.promise) });
      await open(session);
      api.getAlertSet.mockClear();
      api.getAlertSet.mockReturnValueOnce(check.promise);
      editTemplate(session, "Once");
      session.requestSave();
      session.requestSave();
      expect(api.getAlertSet).toHaveBeenCalledOnce();

      check.resolve(alertSetDetail(false));
      await untilPhase(session, "saving");
      session.requestSave();
      save.resolve(api.saveAlertEditorDocument.mock.calls[0]![1]);
      await untilPhase(session, "idle");
      expect(api.saveAlertEditorDocument).toHaveBeenCalledOnce();
    });

    it("reports a failed status check and sends nothing", async () => {
      const { api, seen, session } = setup();
      await open(session);
      api.getAlertSet.mockRejectedValueOnce(new Error("Status storage failed."));
      editTemplate(session, "Unchecked");
      session.requestSave();
      await vi.waitFor(() => expect(seen.errors).toHaveLength(1));

      expect(seen.errors[0]).toMatchObject({
        summary: "The alert set status could not be checked",
        cause: "Status storage failed.",
        nextStep: "Confirm the local service is running, then try saving again."
      });
      expect(session.getSnapshot()).toMatchObject({ savePhase: "idle", review: null });
      expect(api.saveAlertEditorDocument).not.toHaveBeenCalled();
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(true);
    });

    it("reports a failed save to the page, keeps the draft, and sends it again on retry", async () => {
      const { api, seen, session } = setup({ getAlertSet: vi.fn(async () => alertSetDetail(false)) });
      await open(session);
      api.saveAlertEditorDocument.mockRejectedValueOnce(new Error("Disposable storage failed."));
      editTemplate(session, "Retried");
      session.requestSave();
      await vi.waitFor(() => expect(seen.errors).toHaveLength(1));

      expect(seen.errors[0]).toMatchObject({ summary: "The alert was not saved", cause: "Disposable storage failed.", nextStep: "Review the selected profile and highlighted fields, then try again." });
      expect(session.getSnapshot()).toMatchObject({ savePhase: "idle", busy: false });
      expect(seen.saved).toBe(0);
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(true);

      session.requestSave();
      await vi.waitFor(() => expect(seen.saved).toBe(1));
      expect(api.saveAlertEditorDocument.mock.calls[1]![1]).toBe(api.saveAlertEditorDocument.mock.calls[0]![1]);
    });

    it("keeps a failed reviewed save in its review for a retry", async () => {
      const { api, seen, session } = setup();
      await open(session);
      api.saveAlertEditorDocument.mockRejectedValueOnce(new ManagementHttpError("Disposable storage failed", "UNAVAILABLE", "fixture-active-save", "Restart storage, then retry this review."));
      editTemplate(session, "Reviewed");
      session.requestSave();
      await untilPhase(session, "reviewing");
      session.confirmReview();
      await vi.waitFor(() => expect(session.getSnapshot().review?.error).not.toBeNull());

      expect(session.getSnapshot()).toMatchObject({ savePhase: "reviewing", busy: false });
      expect(session.getSnapshot().review?.error).toMatchObject({ summary: "The alert was not saved", referenceId: "fixture-active-save", nextStep: "Restart storage, then retry this review." });
      expect(seen.recorded).toEqual([session.getSnapshot().review!.error]);
      expect(seen.errors).toEqual([]);

      session.dismissReviewError();
      expect(session.getSnapshot().review?.error).toBeNull();
      session.confirmReview();
      await untilPhase(session, "idle");
      expect(api.saveAlertEditorDocument).toHaveBeenCalledTimes(2);
    });

    it("shows the reason in the review when the draft became invalid, and saves once corrected", async () => {
      const { api, seen, session } = setup();
      await open(session);
      editTemplate(session, "Live edit");
      session.requestSave();
      await untilPhase(session, "reviewing");
      seen.draftError = "Message has invalid typography.";
      session.confirmReview();

      expect(session.getSnapshot().savePhase).toBe("reviewing");
      expect(session.getSnapshot().review?.error).toMatchObject({
        summary: "The alert was not saved",
        cause: "Message has invalid typography.",
        nextStep: "Cancel, correct the highlighted field, then save again."
      });
      expect(api.saveAlertEditorDocument).not.toHaveBeenCalled();

      seen.draftError = null;
      session.confirmReview();
      await untilPhase(session, "idle");
      expect(api.saveAlertEditorDocument).toHaveBeenCalledOnce();
    });

    it("keeps edits made during a save as unsaved changes", async () => {
      const save = deferred<AlertEditorDocument>();
      const { api, session } = setup({ getAlertSet: vi.fn(async () => alertSetDetail(false)), saveAlertEditorDocument: vi.fn(() => save.promise) });
      await open(session);
      editTemplate(session, "Submitted");
      session.requestSave();
      await untilPhase(session, "saving");
      editTemplate(session, "Newer");
      save.resolve(api.saveAlertEditorDocument.mock.calls[0]![1]);
      await untilPhase(session, "idle");

      const editor = session.getSnapshot().editor!;
      expect(templateOf(editor.document)).toBe("Newer");
      expect(templateOf(editor.savedDocument)).toBe("Submitted");
      expect(isEditorDirty(editor)).toBe(true);

      // Undo history survives the save: back to what was saved, then to before it.
      expect(session.undo()).toBe(true);
      expect(templateOf(session.getSnapshot().editor!.document)).toBe("Submitted");
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(false);
      expect(session.undo()).toBe(true);
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(true);
      expect(session.redo()).toBe(true);
      expect(session.redo()).toBe(true);
      expect(templateOf(session.getSnapshot().editor!.document)).toBe("Newer");
    });

    it("clears undo history after a normal save", async () => {
      const { session } = setup({ getAlertSet: vi.fn(async () => alertSetDetail(false)) });
      await open(session);
      editTemplate(session, "Saved normally");
      session.requestSave();
      await untilPhase(session, "idle");

      expect(session.getSnapshot().editor!.past).toEqual([]);
      expect(session.undo()).toBe(false);
    });

    it("skips the live check and review for a draft put back to the saved content", async () => {
      const { api, session } = setup();
      await open(session);
      const original = templateOf(session.getSnapshot().editor!.document)!;
      editTemplate(session, "Changed");
      editTemplate(session, original);
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(false);
      api.getAlertSet.mockClear();
      session.requestSave();
      await untilPhase(session, "idle");

      // The page disables Save here; asked anyway, the session sends it unconfirmed and only refreshes the set.
      expect(session.getSnapshot().review).toBeNull();
      expect(api.saveAlertEditorDocument).toHaveBeenCalledExactlyOnceWith("alert-follow", expect.anything(), false);
      expect(api.getAlertSet).toHaveBeenCalledTimes(1);
    });

    it("sends the draft as it was when Save was pressed, and keeps an edit made during the status check unsaved", async () => {
      const check = deferred<AlertSetDetail>();
      const { api, session } = setup();
      await open(session);
      api.getAlertSet.mockReturnValueOnce(check.promise);
      editTemplate(session, "Pressed");
      session.requestSave();
      editTemplate(session, "During check");
      check.resolve(alertSetDetail(false));
      await vi.waitFor(() => expect(api.saveAlertEditorDocument).toHaveBeenCalledOnce());
      await untilPhase(session, "idle");

      expect(templateOf(api.saveAlertEditorDocument.mock.calls[0]![1])).toBe("Pressed");
      const editor = session.getSnapshot().editor!;
      expect(templateOf(editor.document)).toBe("During check");
      expect(templateOf(editor.savedDocument)).toBe("Pressed");
      expect(isEditorDirty(editor)).toBe(true);
    });

    it("sends the active TTS provider and changed priority groups", async () => {
      const selected: AlertEditorDocument = {
        ...raidVariationDocument({ id: "variant-high", name: "High" }),
        layers: [{ id: "layer-tts", name: "Speech", type: "tts", visible: true, order: 0, enabled: true, providerId: "browser-speech", template: "Hi", animation: { mode: "preset", entrance: "none", exit: "none", durationMs: 0, delayMs: 0, easing: "linear" } }]
      };
      const { api, session } = setup({
        getAlertSet: vi.fn(async () => alertSetDetail(false)),
        getAlertVariationAuthoringContext: vi.fn(async () => variationContext(selected, [variationCandidate("variant-low", "Low", { priority: 3 })])),
        listRegisteredProviders: vi.fn(async () => [{ id: "provider-one", kind: "speakerbot", active: true } as RegisteredProviderView])
      }, selected);
      await open(session);
      await vi.waitFor(() => expect(session.getSnapshot().ttsProvidersLoaded).toBe(true));
      session.updatePriorityGroups((groups) => [groups[1]!, groups[0]!]);
      session.requestSave();
      await untilPhase(session, "idle");

      const [alertId, submitted, confirmed, assignments] = api.saveAlertEditorDocument.mock.calls[0]!;
      expect(alertId).toBe("variant-high");
      expect(confirmed).toBe(false);
      expect(submitted.layers).toEqual([expect.objectContaining({ type: "tts", providerId: "speakerbot" })]);
      expect(assignments).toEqual([
        { variationId: "variant-low-resolver", priority: 2 },
        { variationId: "variant-high-resolver", priority: 1 }
      ]);
      expect(session.getSnapshot().variationContext?.candidates.map((candidate) => candidate.priority)).toEqual([null, 1, 2]);
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(false);
    });

    it("refuses to save enabled TTS without an active provider", async () => {
      const selected: AlertEditorDocument = {
        ...editorDocument(),
        layers: [...editorDocument().layers, { id: "layer-tts", name: "Speech", type: "tts", visible: true, order: 9, enabled: true, providerId: "speakerbot", template: "Hi", animation: { mode: "preset", entrance: "none", exit: "none", durationMs: 0, delayMs: 0, easing: "linear" } }]
      };
      const { api, seen, session } = setup({ getAlertSet: vi.fn(async () => alertSetDetail(false)) }, selected);
      await open(session);
      editTemplate(session, "Speech needs a provider");
      session.requestSave();
      await vi.waitFor(() => expect(seen.errors).toHaveLength(1));

      expect(seen.errors[0]).toMatchObject({ summary: "Enabled TTS has no active provider", correction: { route: "/manage/tts-providers" } });
      expect(api.saveAlertEditorDocument).not.toHaveBeenCalled();
      expect(session.getSnapshot().savePhase).toBe("idle");
    });

    it("warns when the save worked but the set status could not be refreshed", async () => {
      const { api, seen, session } = setup({ getAlertSet: vi.fn<AlertEditorSessionApi["getAlertSet"]>(async () => alertSetDetail(false)) });
      await open(session);
      editTemplate(session, "Saved");
      api.getAlertSet.mockResolvedValueOnce(alertSetDetail(false)).mockRejectedValueOnce(new Error("Refresh failed."));
      session.requestSave();
      await untilPhase(session, "idle");
      await vi.waitFor(() => expect(seen.notices).toHaveLength(1));

      expect(seen.notices).toEqual([{ tone: "warning", message: "Alert saved; readiness is unconfirmed." }]);
      expect(seen.errors[0]).toMatchObject({ summary: "Alert saved, but readiness could not be refreshed" });
      expect(session.getSnapshot().setDetail).toBeNull();
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(false);
    });

    it("drops a save that answers after the alert was closed", async () => {
      const save = deferred<AlertEditorDocument>();
      const { api, seen, session } = setup({ getAlertSet: vi.fn(async () => alertSetDetail(false)), saveAlertEditorDocument: vi.fn(() => save.promise) });
      const stop = await open(session);
      editTemplate(session, "Late");
      session.requestSave();
      await untilPhase(session, "saving");
      stop();
      const closed = session.getSnapshot();
      save.resolve(api.saveAlertEditorDocument.mock.calls[0]![1]);
      await save.promise;
      await Promise.resolve();

      expect(session.getSnapshot()).toBe(closed);
      expect(seen).toMatchObject({ saved: 0, notices: [], errors: [] });

      await open(session);
      expect(session.getSnapshot()).toMatchObject({ savePhase: "idle", busy: false });
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(false);
    });
  });

  describe("saving while leaving", () => {
    it("resolves once the save and its status refresh are done", async () => {
      const refresh = deferred<AlertSetDetail>();
      const { api, session } = setup({ getAlertSet: vi.fn<AlertEditorSessionApi["getAlertSet"]>(async () => alertSetDetail(false)) });
      await open(session);
      editTemplate(session, "Leaving");
      api.getAlertSet.mockResolvedValueOnce(alertSetDetail(false)).mockReturnValueOnce(refresh.promise);
      const settled = vi.fn();
      const leaving = session.saveForNavigation().then(settled);
      await vi.waitFor(() => expect(api.saveAlertEditorDocument).toHaveBeenCalledOnce());
      await Promise.resolve();
      expect(settled).not.toHaveBeenCalled();

      refresh.resolve(alertSetDetail(false));
      await leaving;
      expect(settled).toHaveBeenCalledExactlyOnceWith(true);
      expect(api.saveAlertEditorDocument.mock.calls[0]![2]).toBe(false);
    });

    it("goes through the same review, and leaves after it is confirmed", async () => {
      const { api, session } = setup();
      await open(session);
      editTemplate(session, "Leaving live");
      const leaving = session.saveForNavigation();
      await untilPhase(session, "reviewing");
      expect(api.saveAlertEditorDocument).not.toHaveBeenCalled();
      session.confirmReview();

      await expect(leaving).resolves.toBe(true);
      expect(api.saveAlertEditorDocument.mock.calls[0]![2]).toBe(true);
    });

    it("says the review was cancelled", async () => {
      const { api, session } = setup();
      await open(session);
      editTemplate(session, "Leaving live");
      const leaving = session.saveForNavigation();
      await untilPhase(session, "reviewing");
      session.cancelReview();

      await expect(leaving).resolves.toEqual({ saved: false, error: cancelled });
      expect(api.saveAlertEditorDocument).not.toHaveBeenCalled();
      expect(session.getSnapshot()).toMatchObject({ savePhase: "idle", review: null });
    });

    it("refuses while another save runs, and lets that save finish", async () => {
      const check = deferred<AlertSetDetail>();
      const { api, seen, session } = setup();
      await open(session);
      api.getAlertSet.mockReturnValueOnce(check.promise);
      editTemplate(session, "First flow");
      session.requestSave();

      await expect(session.saveForNavigation()).resolves.toEqual({ saved: false, error: inProgress });
      check.resolve(alertSetDetail(true));
      await untilPhase(session, "reviewing");
      await expect(session.saveForNavigation()).resolves.toEqual({ saved: false, error: inProgress });
      session.confirmReview();
      await untilPhase(session, "idle");
      expect(api.saveAlertEditorDocument).toHaveBeenCalledOnce();
      expect(seen.saved).toBe(1);

      editTemplate(session, "Second flow");
      const leaving = session.saveForNavigation();
      await untilPhase(session, "reviewing");
      session.confirmReview();
      await expect(leaving).resolves.toBe(true);
    });

    it("returns a failed status check or save as a recorded error and closes the review", async () => {
      const { api, seen, session } = setup();
      await open(session);
      editTemplate(session, "Leaving");
      api.getAlertSet.mockRejectedValueOnce(new Error("Status storage failed."));
      const checked = await session.saveForNavigation();
      expect(checked).toEqual({ saved: false, error: expect.objectContaining({ summary: "The alert was not saved", cause: "Status storage failed.", nextStep: "Review the selected profile and highlighted fields, then try Save and leave again." }) });

      api.saveAlertEditorDocument.mockRejectedValueOnce(new Error("Database write failed."));
      const leaving = session.saveForNavigation();
      await untilPhase(session, "reviewing");
      session.confirmReview();
      const failed = await leaving;

      expect(failed).toEqual({ saved: false, error: expect.objectContaining({ summary: "The alert was not saved", cause: "Database write failed." }) });
      expect(session.getSnapshot()).toMatchObject({ savePhase: "idle", busy: false, review: null });
      expect(seen.recorded).toHaveLength(2);
      expect(seen.errors).toEqual([]);
      expect(isEditorDirty(session.getSnapshot().editor!)).toBe(true);
    });

    it("returns an invalid draft's reason", async () => {
      const { api, seen, session } = setup({ getAlertSet: vi.fn(async () => alertSetDetail(false)) });
      await open(session);
      editTemplate(session, "Invalid");
      seen.draftError = "Minimum viewers must be a whole number.";

      await expect(session.saveForNavigation()).resolves.toEqual({ saved: false, error: expect.objectContaining({ summary: "The alert was not saved", cause: "Minimum viewers must be a whole number." }) });
      expect(api.saveAlertEditorDocument).not.toHaveBeenCalled();
      expect(session.getSnapshot().savePhase).toBe("idle");
    });

    it("closes the review and returns the reason when the draft became invalid before it was confirmed", async () => {
      const { api, seen, session } = setup();
      await open(session);
      editTemplate(session, "Leaving live");
      const leaving = session.saveForNavigation();
      await untilPhase(session, "reviewing");
      seen.draftError = "Message has invalid typography.";
      session.confirmReview();

      await expect(leaving).resolves.toEqual({ saved: false, error: expect.objectContaining({ summary: "The alert was not saved", cause: "Message has invalid typography." }) });
      expect(session.getSnapshot()).toMatchObject({ savePhase: "idle", review: null });
      expect(api.saveAlertEditorDocument).not.toHaveBeenCalled();
    });

    it("settles a pending leave when the alert is closed", async () => {
      const { session } = setup();
      const stop = await open(session);
      editTemplate(session, "Leaving live");
      const leaving = session.saveForNavigation();
      await untilPhase(session, "reviewing");
      stop();

      await expect(leaving).resolves.toEqual({ saved: false, error: inProgress });
    });
  });

  describe("one operation at a time", () => {
    it("holds the lock for a test send or design copy, and refuses a save meanwhile", async () => {
      const task = deferred<void>();
      const { api, session } = setup({ getAlertSet: vi.fn(async () => alertSetDetail(false)) });
      await open(session);
      editTemplate(session, "Locked");
      const running = session.runExclusive(() => task.promise);
      expect(session.getSnapshot().busy).toBe(true);

      session.requestSave();
      await expect(session.saveForNavigation()).resolves.toEqual({ saved: false, error: inProgress });
      await expect(session.runExclusive(async () => { throw new Error("must not run"); })).resolves.toBe(false);
      expect(api.saveAlertEditorDocument).not.toHaveBeenCalled();

      task.resolve();
      await expect(running).resolves.toBe(true);
      expect(session.getSnapshot().busy).toBe(false);
    });

    it("refuses a test send or design copy while a save runs", async () => {
      const save = deferred<AlertEditorDocument>();
      const { api, session } = setup({ getAlertSet: vi.fn(async () => alertSetDetail(false)), saveAlertEditorDocument: vi.fn(() => save.promise) });
      await open(session);
      editTemplate(session, "Saving");
      session.requestSave();
      await untilPhase(session, "saving");
      const task = vi.fn(async () => undefined);

      await expect(session.runExclusive(task)).resolves.toBe(false);
      expect(task).not.toHaveBeenCalled();
      save.resolve(api.saveAlertEditorDocument.mock.calls[0]![1]);
      await untilPhase(session, "idle");
      await expect(session.runExclusive(task)).resolves.toBe(true);
    });

    it("releases the lock when the task fails", async () => {
      const { session } = setup();
      await open(session);
      await expect(session.runExclusive(async () => { throw new Error("Task failed."); })).rejects.toThrow("Task failed.");
      expect(session.getSnapshot().busy).toBe(false);
    });
  });
});
