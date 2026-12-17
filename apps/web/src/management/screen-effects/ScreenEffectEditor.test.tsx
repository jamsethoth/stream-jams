import { renderManagement as render } from "../../test-support/render-management.js";
import { createTestMediaPreviewApi } from "../../test-support/media-preview-fixture.js";
import { ManagementHttpError } from "../management-http-client.js";
import { createStoryEffectSets } from "../../stories/screen-effect-set-fixtures.js";
import {
  createScreenEffectDocument,
  screenEffectDocumentSchema,
  type AssetLibraryItem,
  type RegisteredProviderView,
  type ScreenEffectDocument
} from "@stream-jams/core";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssetApi } from "../assets/asset-api.js";
import type { AudioApi } from "../audio/audio-api.js";
import type { ManagementApi } from "../management-api.js";
import { DirtyNavigationProvider, useManagementNavigation } from "../navigation/dirty-navigation.js";
import { ScreenEffectEditor } from "./ScreenEffectEditor.js";
import type { ScreenEffectsApi } from "./screen-effects-api.js";

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("ScreenEffectEditor", () => {
  it("owns failed Save and leave once in the real guard, retaining context, retry and the draft", async () => {
    const user = userEvent.setup();
    const saved = enabledEffect(false);
    const api = effectApi(saved);
    let rejectSave!: (error: unknown) => void;
    api.update = vi.fn(() => new Promise<ScreenEffectDocument>((_resolve, reject) => { rejectSave = reject; }));
    window.history.replaceState(null, "", `/manage/modules/screen-effects/editor/${saved.id}`);
    // Stable API identities preserve the editor load across guard renders.
    const management = managementApi();
    const audio = audioApi();
    const assets = assetApi();
    function StableHarness() {
      const navigation = useManagementNavigation();
      return <>{navigation.guard}<ScreenEffectEditor api={api} assetApi={assets} audioApi={audio} create={false} effectId={saved.id} managementApi={management} onBack={() => navigation.requestNavigation({ id: "modules-screen-effects" })} /></>;
    }
    render(<DirtyNavigationProvider><StableHarness /></DirtyNavigationProvider>);
    await user.click(await screen.findByRole("tab", { name: "Effect" }));
    fireEvent.change(screen.getByLabelText("Effect name"), { target: { value: "Navigation draft" } });
    await user.click(screen.getByRole("button", { name: "Back to Screen Effects" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Leave with unsaved changes?" }));
    await user.dblClick(dialog.getByRole("button", { name: "Save and leave" }));
    expect(api.update).toHaveBeenCalledOnce();
    expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeVisible();
    await act(async () => rejectSave(new ManagementHttpError("Storage unavailable", "UNAVAILABLE", "navigation-ref", "Restart the local service.")));
    const alert = await dialog.findByRole("alert");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(alert).toHaveTextContent("The Screen Effect was not saved. The draft is still here.");
    expect(alert).toHaveTextContent("Storage unavailable");
    expect(alert).toHaveTextContent("Restart the local service.");
    expect(alert).toHaveTextContent("navigation-ref");
    expect(dialog.getByRole("link", { name: "Open Diagnostics" })).toHaveAttribute("href", "/manage/diagnostics?reference=navigation-ref");
    await user.click(dialog.getByRole("button", { name: "Dismiss error" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Save and leave" }));
    expect(api.update).toHaveBeenCalledTimes(2);
    await act(async () => rejectSave(new ManagementHttpError("Storage unavailable", "UNAVAILABLE", "navigation-ref", "Restart the local service.")));
    await dialog.findByRole("alert");
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Effect name")).toHaveValue("Navigation draft");
    await user.click(screen.getByRole("button", { name: "Back to Screen Effects" }));
    expect(await screen.findByRole("dialog")).not.toHaveTextContent("navigation-ref");
    api.update = vi.fn(async (_id, candidate) => candidate);
    await user.click(screen.getByRole("button", { name: "Save and leave" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.update).toHaveBeenCalledExactlyOnceWith(saved.id, expect.objectContaining({ name: "Navigation draft" }), false);
    expect(window.location.pathname).toBe("/manage/modules/screen-effects");
  });

  describe("save flow", () => {
    const saveInProgress = "Another save is in progress. Finish or cancel it, then choose Save and leave again.";
    const reviewCancelled = "The live review was cancelled, so nothing was saved. Choose Save and leave to review again, or Cancel to keep editing.";

    // Stable API identities preserve the editor load across guard renders.
    function renderWithGuard(api: ScreenEffectsApi, saved: ScreenEffectDocument) {
      const management = managementApi();
      const audio = audioApi();
      const assets = assetApi();
      window.history.replaceState(null, "", `/manage/modules/screen-effects/editor/${saved.id}`);
      function Harness() {
        const navigation = useManagementNavigation();
        const route = navigation.route;
        const effectId = route.id === "screen-effect-editor" ? route.effectId : null;
        return <>{navigation.guard}
          {effectId === null ? <p>Left the editor</p> : <ScreenEffectEditor api={api} assetApi={assets} audioApi={audio} create={false} effectId={effectId} managementApi={management} onBack={() => navigation.requestNavigation({ id: "modules-screen-effects" })} />}
          <button onClick={() => navigation.requestNavigation({ id: "screen-effect-editor", effectId: "effect-two" })} type="button">Open second effect</button>
        </>;
      }
      render(<DirtyNavigationProvider><Harness /></DirtyNavigationProvider>);
    }

    async function rename(user: ReturnType<typeof userEvent.setup>, name: string) {
      await user.click(await screen.findByRole("tab", { name: "Effect" }));
      fireEvent.change(screen.getByLabelText("Effect name"), { target: { value: name } });
    }

    async function saveAndLeave(user: ReturnType<typeof userEvent.setup>) {
      await user.click(screen.getByRole("button", { name: "Back to Screen Effects" }));
      const guard = await screen.findByRole("dialog", { name: "Leave with unsaved changes?" });
      await user.click(within(guard).getByRole("button", { name: "Save and leave" }));
      return guard;
    }

    it("reviews a live effect when leaving, then saves confirmed and leaves", async () => {
      const user = userEvent.setup();
      const saved = enabledEffect();
      const api = effectApi(saved);
      renderWithGuard(api, saved);
      await rename(user, "Live leaving draft");
      await saveAndLeave(user);

      const review = await screen.findByRole("dialog", { name: "Save live Screen Effect changes?" });
      expect(api.update).not.toHaveBeenCalled();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await user.click(within(review).getByRole("button", { name: "Save live changes" }));

      expect(await screen.findByText("Left the editor")).toBeVisible();
      expect(api.update).toHaveBeenCalledExactlyOnceWith(saved.id, expect.objectContaining({ name: "Live leaving draft" }), true);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(window.location.pathname).toBe("/manage/modules/screen-effects");
    });

    it("stays with the draft and says the review was cancelled when leaving", async () => {
      const user = userEvent.setup();
      const saved = enabledEffect();
      const api = effectApi(saved);
      renderWithGuard(api, saved);
      await rename(user, "Kept draft");
      const guard = await saveAndLeave(user);
      await user.click(within(await screen.findByRole("dialog", { name: "Save live Screen Effect changes?" })).getByRole("button", { name: "Cancel" }));

      expect(await within(guard).findByRole("alert")).toHaveTextContent(reviewCancelled);
      expect(screen.queryByRole("dialog", { name: "Save live Screen Effect changes?" })).not.toBeInTheDocument();
      expect(api.update).not.toHaveBeenCalled();
      await user.click(within(guard).getByRole("button", { name: "Cancel" }));
      expect(screen.getByLabelText("Effect name")).toHaveValue("Kept draft");
      expect(screen.getByText("Unsaved changes")).toBeVisible();
    });

    it("returns a failed reviewed save to the leave dialog and keeps the draft", async () => {
      const user = userEvent.setup();
      const saved = enabledEffect();
      const api = effectApi(saved);
      api.update = vi.fn(async () => { throw new ManagementHttpError("Storage unavailable", "UNAVAILABLE", "leave-ref"); });
      renderWithGuard(api, saved);
      await rename(user, "Kept draft");
      const guard = await saveAndLeave(user);
      await user.click(within(await screen.findByRole("dialog", { name: "Save live Screen Effect changes?" })).getByRole("button", { name: "Save live changes" }));

      const alert = await within(guard).findByRole("alert");
      expect(alert).toHaveTextContent("The Screen Effect was not saved. The draft is still here.");
      expect(alert).toHaveTextContent("Storage unavailable");
      expect(screen.getAllByRole("alert")).toHaveLength(1);
      expect(screen.queryByRole("dialog", { name: "Save live Screen Effect changes?" })).not.toBeInTheDocument();
      expect(window.location.pathname).toBe(`/manage/modules/screen-effects/editor/${saved.id}`);
      await user.click(within(guard).getByRole("button", { name: "Cancel" }));
      expect(screen.getByLabelText("Effect name")).toHaveValue("Kept draft");
      expect(screen.getByText("Unsaved changes")).toBeVisible();
    });

    it("refuses Save and leave while the live review is open, and lets that review finish", async () => {
      const user = userEvent.setup();
      const saved = enabledEffect();
      const api = effectApi(saved);
      renderWithGuard(api, saved);
      await rename(user, "Reviewed draft");
      await user.click(screen.getByRole("button", { name: /^Save$/u }));
      const review = await screen.findByRole("dialog", { name: "Save live Screen Effect changes?" });
      // The review covers the page, so the leave request comes from outside it, as the browser's Back would.
      fireEvent.click(screen.getByRole("button", { name: "Open second effect", hidden: true }));
      const guard = await screen.findByRole("dialog", { name: "Leave with unsaved changes?" });
      fireEvent.click(within(guard).getByRole("button", { name: "Save and leave", hidden: true }));

      expect(await within(guard).findByText(saveInProgress)).toBeInTheDocument();
      expect(api.update).not.toHaveBeenCalled();
      fireEvent.click(within(guard).getByRole("button", { name: "Cancel", hidden: true }));
      await user.click(within(review).getByRole("button", { name: "Save live changes" }));
      expect(await screen.findByRole("status")).toHaveTextContent("Screen Effect saved");
      expect(api.update).toHaveBeenCalledExactlyOnceWith(saved.id, expect.objectContaining({ name: "Reviewed draft" }), true);
      expect(window.location.pathname).toBe(`/manage/modules/screen-effects/editor/${saved.id}`);
    });

    it("refuses Save and leave while a save is running, with the real reason", async () => {
      const user = userEvent.setup();
      const saved = enabledEffect(false);
      const api = effectApi(saved);
      let finish!: (document: ScreenEffectDocument) => void;
      api.update = vi.fn(() => new Promise<ScreenEffectDocument>((resolve) => { finish = resolve; }));
      renderWithGuard(api, saved);
      await rename(user, "Running save");
      await user.click(screen.getByRole("button", { name: /^Save$/u }));
      expect(api.update).toHaveBeenCalledOnce();
      const guard = await saveAndLeave(user);

      expect(await within(guard).findByRole("alert")).toHaveTextContent(saveInProgress);
      expect(api.update).toHaveBeenCalledOnce();
      expect(window.location.pathname).toBe(`/manage/modules/screen-effects/editor/${saved.id}`);
      await act(async () => finish(vi.mocked(api.update).mock.calls[0]![1]));
      expect(await screen.findByText("All changes saved")).toBeVisible();
    });

    it("opens the review without an error when the set went live after the editor opened", async () => {
      const user = userEvent.setup();
      const saved = enabledEffect();
      const api = effectApi(saved);
      api.listSets = async () => [{ id: "inactive", name: "Gaming", active: false, effectIds: [saved.id] }];
      api.update = vi.fn(async (_id, candidate, confirmed) => {
        if (!confirmed) throw new ManagementHttpError("This set is now live", "SCREEN_EFFECT_LIVE_IMPACT_CONFIRMATION_REQUIRED", null);
        return candidate;
      });
      renderWithGuard(api, saved);
      await rename(user, "Went live");
      await user.click(screen.getByRole("button", { name: /^Save$/u }));

      const review = await screen.findByRole("dialog", { name: "Save live Screen Effect changes?" });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.queryByText(/was not saved/u)).not.toBeInTheDocument();
      await user.click(within(review).getByRole("button", { name: "Save live changes" }));
      expect(await screen.findByRole("status")).toHaveTextContent("Screen Effect saved");
      expect(api.update).toHaveBeenLastCalledWith(saved.id, expect.objectContaining({ name: "Went live" }), true);
    });

    it("reviews and leaves when the server asks for confirmation during Save and leave", async () => {
      const user = userEvent.setup();
      const saved = enabledEffect();
      const api = effectApi(saved);
      api.listSets = async () => [{ id: "inactive", name: "Gaming", active: false, effectIds: [saved.id] }];
      api.update = vi.fn(async (_id, candidate, confirmed) => {
        if (!confirmed) throw new ManagementHttpError("This set is now live", "SCREEN_EFFECT_LIVE_IMPACT_CONFIRMATION_REQUIRED", null);
        return candidate;
      });
      renderWithGuard(api, saved);
      await rename(user, "Went live while leaving");
      await saveAndLeave(user);

      const review = await screen.findByRole("dialog", { name: "Save live Screen Effect changes?" });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await user.click(within(review).getByRole("button", { name: "Save live changes" }));
      expect(await screen.findByText("Left the editor")).toBeVisible();
      expect(vi.mocked(api.update).mock.calls.map((call) => call[2])).toEqual([false, true]);
    });

    it("keeps a save that answers late away from the effect opened after it", async () => {
      const user = userEvent.setup();
      const first = enabledEffect(false);
      const second = screenEffectDocumentSchema.parse({ ...first, id: "effect-two", name: "Effect two" });
      const api = effectApi(first);
      api.get = vi.fn(async (id) => id === second.id ? second : first);
      let finish!: (document: ScreenEffectDocument) => void;
      api.update = vi.fn(() => new Promise<ScreenEffectDocument>((resolve) => { finish = resolve; }));
      renderWithGuard(api, first);
      await rename(user, "First effect edit");
      await user.click(screen.getByRole("button", { name: /^Save$/u }));
      expect(api.update).toHaveBeenCalledOnce();
      await user.click(screen.getByRole("button", { name: "Open second effect" }));
      await user.click(within(await screen.findByRole("dialog", { name: "Leave with unsaved changes?" })).getByRole("button", { name: "Discard" }));
      expect(await screen.findByRole("heading", { name: "Effect two", level: 1 })).toBeVisible();

      await act(async () => finish(vi.mocked(api.update).mock.calls[0]![1]));
      expect(screen.getByRole("heading", { name: "Effect two", level: 1 })).toBeVisible();
      expect(screen.getByText("All changes saved")).toBeVisible();
      expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
      expect(screen.queryByText("Screen Effect saved.")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Save$/u })).toBeDisabled();
    });
  });

  it("does not offer animation controls for Screen Effects", async () => {
    renderEditor({ api: effectApi(enabledEffect(false)), create: false, document: enabledEffect(false) });
    expect(await screen.findByRole("heading", { name: "Variant settings" })).toBeVisible();
    expect(screen.queryByRole("checkbox", { name: "Use a preset animation" })).not.toBeInTheDocument();
  });

  it("groups related asset commands into consistently spaced rows", async () => {
    renderEditor({ api: effectApi(enabledEffect(false)), create: false, document: enabledEffect(false) });
    expect(await screen.findByRole("button", { name: "Choose visual asset" })).toHaveClass("mantine-Button-root");
    expect(screen.getByRole("button", { name: "Choose visual asset" }).parentElement).toHaveClass("screen-effects-button-row");
    expect(screen.getByRole("button", { name: "Choose sound asset" }).parentElement).toHaveClass("screen-effects-button-row");
  });

  it("locks reviewed saving, keeps one typed failure, then retries the preserved draft", async () => {
    const saved = enabledEffect(true);
    let reject!: (error: unknown) => void;
    const api = effectApi(saved);
    api.update = vi.fn(() => new Promise<ScreenEffectDocument>((_resolve, fail) => { reject = fail; }));
    const user = userEvent.setup();
    renderEditor({ api, create: false, document: saved });
    await user.click(await screen.findByRole("tab", { name: "Effect" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Effect name" }), { target: { value: "Reviewed draft" } });
    await user.click(screen.getByRole("button", { name: "Save" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Save live Screen Effect changes?" }));
    const confirm = dialog.getByRole("button", { name: "Save live changes" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(api.update).toHaveBeenCalledTimes(1);
    expect(confirm).toBeDisabled();
    expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeVisible();
    await act(async () => reject(new ManagementHttpError("Unavailable", "UNAVAILABLE", "review-reference", "Restart storage, then retry.")));
    expect(await dialog.findByRole("alert")).toHaveTextContent("review-reference");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    api.update = vi.fn(async (_id, candidate) => candidate);
    await user.click(confirm);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.update).toHaveBeenCalledExactlyOnceWith(saved.id, expect.objectContaining({ name: "Reviewed draft" }), true);
  });

  it("warns that the saved test plays on live sources before and inside its review", async () => {
    const saved = enabledEffect(true);
    const user = userEvent.setup();
    renderEditor({ api: effectApi(saved), create: false, document: saved });
    const trigger = await screen.findByRole("button", { name: "Test saved…" });
    expect(trigger).toHaveAccessibleDescription("Test saved plays on your live sources and OBS.");
    expect(screen.getByText("Test saved plays on your live sources and OBS.")).toBeVisible();
    await user.click(trigger);
    const dialog = within(await screen.findByRole("dialog", { name: "Test saved Screen Effect?" }));
    expect(dialog.getByRole("note")).toHaveTextContent("Plays on your live sources and OBS. Viewers will see and hear this test, including its audio.");
  });

  it("locks explicit live-test cancellation while its single request remains pending", async () => {
    const saved = enabledEffect(true);
    let resolve!: (value: Awaited<ReturnType<ScreenEffectsApi["test"]>>) => void;
    const api = effectApi(saved);
    api.test = vi.fn(() => new Promise<Awaited<ReturnType<ScreenEffectsApi["test"]>>>(done => { resolve = done; }));
    const user = userEvent.setup();
    renderEditor({ api, create: false, document: saved });
    await user.click(await screen.findByRole("button", { name: "Test saved…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Test saved Screen Effect?" }));
    const confirm = dialog.getByRole("button", { name: "Confirm live test" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(api.test).toHaveBeenCalledTimes(1);
    expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeVisible();
    await act(async () => resolve({ effectId: saved.id, occurrenceId: "reviewed-test", status: "queued" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("status")).toHaveTextContent("reviewed-test");
  });

  it("edits every media volume as a percentage through 200 percent", async () => {
    const user = userEvent.setup();
    const saved = enabledEffect(false);
    const api = effectApi(saved);
    renderEditor({ api, create: false, document: saved });

    expect(await screen.findByRole("spinbutton", { name: "Sound volume" })).toHaveValue(60);
    expect(screen.getByRole("spinbutton", { name: "Embedded audio volume" })).toHaveValue(50);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Sound volume" }), { target: { value: "200" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Embedded audio volume" }), { target: { value: "200" } });
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(api.update).toHaveBeenCalledWith(saved.id, expect.objectContaining({
      variants: [expect.objectContaining({
        sound: expect.objectContaining({ volume: 2 }),
        visual: expect.objectContaining({ audioVolume: 2 })
      })]
    }), false));
  });

  it("preserves a draft and requests confirmation if its inactive set became live", async () => {
    const saved = enabledEffect();
    const api = effectApi(saved);
    api.listSets = async () => [{ id: "inactive", name: "Gaming", active: false, effectIds: [saved.id] }];
    api.update = vi.fn(async (_id, candidate, confirmed) => {
      if (!confirmed) throw new ManagementHttpError("This set is now live", "SCREEN_EFFECT_LIVE_IMPACT_CONFIRMATION_REQUIRED", null);
      return candidate;
    });
    renderEditor({ api, create: false, document: saved });
    await userEvent.click(await screen.findByRole("tab", { name: "Effect" }));
    await userEvent.clear(screen.getByLabelText("Effect name"));
    await userEvent.type(screen.getByLabelText("Effect name"), "Kept draft");
    await userEvent.click(screen.getByRole("button", { name: /^Save$/u }));
    await userEvent.click(await screen.findByRole("button", { name: "Save live changes" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Screen Effect saved");
    expect(api.update).toHaveBeenLastCalledWith(saved.id, expect.objectContaining({ name: "Kept draft" }), true);
  });

  it("switches inspector sections by keyboard without losing draft changes", async () => {
    const user = userEvent.setup();
    renderEditor({ api: effectApi(), create: true });
    const effectTab = await screen.findByRole("tab", { name: "Effect" });
    await user.click(effectTab);
    await user.clear(screen.getByLabelText("Effect name"));
    await user.type(screen.getByLabelText("Effect name"), "Retained draft");
    await user.click(effectTab);
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Triggers" })).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Trusted triggers" })).toBeVisible();
    expect(screen.queryByLabelText("Effect name")).not.toBeInTheDocument();
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", screen.getByRole("tab", { name: "Triggers" }).id);
    await user.keyboard("{Home}");
    expect(screen.getByRole("tab", { name: "Variant" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Variant" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "Triggers" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Triggers" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByLabelText("Effect name")).toHaveValue("Retained draft");
  });

  it("keeps a new disabled draft local until explicit valid Save", async () => {
    const user = userEvent.setup();
    const api = effectApi();
    renderEditor({ api, create: true });

    await user.click(await screen.findByRole("tab", { name: "Effect" }));
    expect(await screen.findByDisplayValue("New Screen Effect")).toBeInTheDocument();
    expect(api.create).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("tab", { name: "Variant" }));
    await user.click(screen.getByRole("button", { name: "Choose visual asset" }));
    await user.click(await screen.findByRole("button", { name: /Image one/ }));
    await user.click(screen.getByRole("button", { name: "Use selected asset" }));
    expect(api.create).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(api.create).toHaveBeenCalledWith(expect.objectContaining({
      id: "effect-new",
      enabled: false,
      variants: [expect.objectContaining({
        visual: expect.objectContaining({ assetId: "image-one" }),
        visualOutputs: { browserSource: true, desktop: false }
      })]
    }), "screen-effects-default");

    await user.click(await screen.findByRole("tab", { name: "Effect" }));
    const name = screen.getByLabelText("Effect name");
    await user.clear(name);
    await user.type(name, "Saved then edited");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(api.update).toHaveBeenCalledWith(
      "effect-new",
      expect.objectContaining({ name: "Saved then edited" }),
      false
    );
  });

  it("refreshes Match longest media when a fresh picker asset is selected after the editor opens", async () => {
    const user = userEvent.setup();
    const saved = enabledEffect(false);
    const shortVideo = { ...asset("video-one", "Short clip", "video"), durationMs: 1_000 };
    const longVideo = { ...asset("video-long", "Long clip", "video"), durationMs: 8_000 };
    const initialAssets = [shortVideo, asset("tone-one", "Tone one", "audio")];
    const listAssetLibraryItems = vi.fn()
      .mockResolvedValueOnce(initialAssets)
      .mockResolvedValue([shortVideo, longVideo, initialAssets[1]!]);
    renderEditor({
      api: effectApi(saved),
      create: false,
      document: saved,
      managementApi: managementApi({ listAssetLibraryItems })
    });

    await user.click(await screen.findByRole("tab", { name: "Variant" }));
    expect(screen.getByText("Matched to Short clip (1s).")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Choose visual asset" }));
    await user.click(await screen.findByRole("button", { name: /Long clip, video/u }));
    await user.click(screen.getByRole("button", { name: "Use selected asset" }));

    expect(screen.getByText("Matched to Long clip (8s).")).toBeInTheDocument();
  });

  it("previews locally without live delivery and confirms saved test destinations", async () => {
    const user = userEvent.setup();
    const saved = enabledEffect();
    const api = effectApi(saved);
    renderEditor({ api, create: false, document: saved });

    await user.click(await screen.findByRole("button", { name: "Preview" }));
    expect(screen.getByRole("region", { name: "Effect canvas" })).toHaveTextContent("Local draft preview with sound");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.test).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Stop preview" }));

    await user.click(screen.getByRole("button", { name: "Test saved…" }));
    const dialog = screen.getByRole("dialog", { name: "Test saved Screen Effect?" });
    expect(dialog).toHaveTextContent("Saved input");
    expect(dialog).toHaveTextContent("OBS Browser Source visual");
    expect(dialog).toHaveTextContent("OBS Browser Source audio");
    expect(dialog).toHaveTextContent("Headphones");
    expect(api.test).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Confirm live test" }));
    expect(api.test).toHaveBeenCalledWith(saved.id, saved.variants[0]!.id, true);
  });

  it("retains the draft after a failed save", async () => {
    const user = userEvent.setup();
    const saved = enabledEffect(false);
    const api = effectApi(saved);
    vi.mocked(api.update).mockRejectedValue(new Error("Storage failed (ref-effect-save)"));
    renderEditor({ api, create: false, document: saved });

    await user.click(await screen.findByRole("tab", { name: "Effect" }));
    const name = await screen.findByLabelText("Effect name");
    await user.clear(name);
    await user.type(name, "Unsaved effect name");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Storage failed");
    expect(screen.getByLabelText("Effect name")).toHaveValue("Unsaved effect name");
  });

  it("keeps successful editor context visible and reports retryable source failures", async () => {
    const user = userEvent.setup();
    const getTwitchStatus = vi.fn()
      .mockRejectedValueOnce(new Error("Twitch status unavailable (ref-effect-context)"))
      .mockResolvedValueOnce({
        connected: false,
        authorizationState: "disconnected",
        missingScopes: [],
        account: null
      });
    renderEditor({
      api: effectApi(enabledEffect(false)),
      create: false,
      document: enabledEffect(false),
      managementApi: managementApi({ getTwitchStatus })
    });

    await user.click(await screen.findByRole("tab", { name: "Effect" }));
    expect(await screen.findByLabelText("Effect name")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("Twitch connection");
    expect(screen.getByRole("alert")).toHaveTextContent("ref-effect-context");

    await user.click(await screen.findByRole("tab", { name: "Variant" }));
    await user.click(screen.getByRole("button", { name: "Choose visual asset" }));
    expect(await screen.findByRole("button", { name: /Image one/u })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Retry editor context" }));

    await waitFor(() => expect(screen.queryByText("Some editor context could not be loaded.")).not.toBeInTheDocument());
    expect(getTwitchStatus).toHaveBeenCalledTimes(2);
  });

  it("preserves edits made while a save request is in flight", async () => {
    const user = userEvent.setup();
    const saved = enabledEffect(false);
    const api = effectApi(saved);
    let finishSave!: () => void;
    vi.mocked(api.update).mockImplementation(async (_id, candidate) => new Promise((resolve) => {
      finishSave = () => resolve(candidate);
    }));
    renderEditor({ api, create: false, document: saved });

    await user.click(await screen.findByRole("tab", { name: "Effect" }));
    const name = await screen.findByLabelText("Effect name");
    await user.clear(name);
    await user.type(name, "Submitted name");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce());

    await user.clear(name);
    await user.type(name, "Edited while saving");
    await act(async () => finishSave());

    expect(name).toHaveValue("Edited while saving");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("confirms variant removal and persists it through Save", async () => {
    const user = userEvent.setup();
    const saved = effectWithWeightedVariant();
    const api = effectApi(saved);
    renderEditor({ api, create: false, document: saved });

    await user.click(await screen.findByRole("button", { name: "Alternate variant" }));
    expect(screen.getByRole("button", { name: "Remove variant" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Remove variant" }));

    const dialog = screen.getByRole("dialog", { name: "Remove Alternate variant?" });
    expect(dialog).toHaveTextContent("The variant will be removed from this draft");
    await user.click(within(dialog).getByRole("button", { name: "Remove variant" }));

    expect(screen.queryByRole("button", { name: "Alternate variant" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Default variant" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(api.update).toHaveBeenCalledWith(
      saved.id,
      expect.objectContaining({ variants: [expect.objectContaining({ id: "variant-one" })] }),
      false
    );
  });

  it("restores focus after variant removal leaves the draft invalid", async () => {
    const user = userEvent.setup();
    const saved = effectWithWeightedVariant();
    renderEditor({ api: effectApi(saved), create: false, document: saved });

    await user.click(await screen.findByRole("button", { name: "Alternate variant" }));
    await user.clear(screen.getByLabelText("Variant name"));
    expect(screen.getByRole("button", { name: "Copy variant" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Default variant" }));
    await user.click(screen.getByRole("button", { name: "Remove variant" }));
    await user.click(within(screen.getByRole("dialog", { name: "Remove Default variant?" })).getByRole("button", { name: "Remove variant" }));

    expect(screen.getByRole("button", { name: "New variant" })).toHaveFocus();
  });

  it("marks unadvertised Streamer.bot bindings unavailable and omits them from new trigger choices", async () => {
    const saved = screenEffectDocumentSchema.parse({
      ...enabledEffect(false),
      bindings: [{
        id: "binding-missing",
        selector: {
          match: { kind: "external", providerKind: "streamerbot", sourceKey: "OBS", eventType: "MissingEvent" },
          sources: "any",
          conditions: []
        }
      }]
    });
    const streamerBotProvider: RegisteredProviderView = {
      id: "provider-streamerbot",
      name: "Streamer.bot",
      kind: "streamerbot",
      capability: "event-source",
      active: true,
      connectionState: "connected",
      intakeState: "active",
      liveStatus: "healthy",
      validatedAt: "2026-09-13T12:00:00.000Z",
      error: null,
      usedByAlertCount: 0
    };
    const providerManagementApi = managementApi({
      listRegisteredProviders: vi.fn(async () => [streamerBotProvider]),
      getStreamerBotSubscriptions: vi.fn(async () => ({
        providerId: "provider-streamerbot",
        forwardTwitchEvents: true,
        available: true,
        sources: [{ sourceKey: "OBS", eventTypes: ["SceneChanged"] }],
        selected: [{ sourceKey: "OBS", eventTypes: ["MissingEvent"] }],
        unavailableSelections: [{ sourceKey: "OBS", eventTypes: ["MissingEvent"] }],
        twitchBroadcasterId: null
      }))
    });

    renderEditor({ api: effectApi(saved), create: false, document: saved, managementApi: providerManagementApi });

    await userEvent.click(await screen.findByRole("tab", { name: "Triggers" }));
    expect(await screen.findByText("Unavailable — review event source setup")).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "OBS / MissingEvent" })).not.toBeInTheDocument();
  });

  it("adds a stream event trigger with typed conditions and a source restriction, once", async () => {
    const user = userEvent.setup();
    const saved = enabledEffect(false);
    const api = effectApi(saved);
    renderEditor({ api, create: false, document: saved });

    await user.click(await screen.findByRole("tab", { name: "Triggers" }));
    await user.selectOptions(screen.getByLabelText("Event type"), "raid");
    await user.selectOptions(screen.getByLabelText("Event source"), "twitch");
    await user.click(screen.getByRole("button", { name: "Add condition" }));
    await user.selectOptions(screen.getByLabelText("Event conditions Raid viewers operator"), "min");
    const value = screen.getByLabelText("Event conditions Raid viewers value");
    await user.clear(value);
    expect(screen.getByRole("button", { name: "Add event trigger" })).toBeDisabled();
    await user.type(value, "10");
    await user.click(screen.getByRole("button", { name: "Add event trigger" }));

    expect(screen.getByText("Raid · Raid viewers is at least 10 · Twitch only")).toBeVisible();
    expect(screen.getByText("No conditions. Every matching raid event is eligible.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Add condition" }));
    await user.selectOptions(screen.getByLabelText("Event conditions Raid viewers operator"), "min");
    await user.clear(screen.getByLabelText("Event conditions Raid viewers value"));
    await user.type(screen.getByLabelText("Event conditions Raid viewers value"), "10");
    await user.click(screen.getByRole("button", { name: "Add event trigger" }));
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent("This effect already has that trigger.");
    expect(screen.getAllByText("Raid · Raid viewers is at least 10 · Twitch only")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(api.update).toHaveBeenCalledWith("effect-one", expect.objectContaining({
      bindings: [expect.objectContaining({
        selector: { match: { kind: "canonical", type: "raid" }, sources: ["twitch"], conditions: [{ field: "raidViewers", operator: "min", value: 10 }] }
      })]
    }), false);
  });

  it("shows one weighted model and simulates its local selection distribution", async () => {
    const user = userEvent.setup();
    const base = enabledEffect();
    const saved = screenEffectDocumentSchema.parse({
      ...base,
      variants: [
        { ...base.variants[0]!, weight: 1 },
        { ...base.variants[0]!, id: "variant-alternate", name: "Alternate", weight: 3 }
      ]
    });
    const api = effectApi(saved);
    let selection = 0;
    vi.spyOn(Math, "random").mockImplementation(() => selection++ % 4 === 0 ? 0 : 0.5);
    renderEditor({ api, create: false, document: saved });

    expect(await screen.findByLabelText("Variant weight")).toBeEnabled();
    expect(screen.queryByLabelText("Variant kind")).not.toBeInTheDocument();
    expect(screen.getByText("Weight 1 · 25% expected · Enabled")).toBeVisible();
    expect(screen.getByText("Weight 3 · 75% expected · Enabled")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Simulate 1,000 selections" }));

    const table = screen.getByRole("table", { name: "Weight simulation" });
    expect(within(table).getByRole("row", { name: "Default 1 25% 250 25%" })).toBeVisible();
    expect(within(table).getByRole("row", { name: "Alternate 3 75% 750 75%" })).toBeVisible();
    expect(api.create).not.toHaveBeenCalled();
    expect(api.update).not.toHaveBeenCalled();
    expect(api.test).not.toHaveBeenCalled();
  });

  it("creates a blank variant and explains queue priority without exposing effect cooldown", async () => {
    const user = userEvent.setup();
    renderEditor({ api: effectApi(enabledEffect()), create: false, document: enabledEffect() });

    await user.click(await screen.findByRole("button", { name: "New variant" }));

    expect(screen.getByLabelText("Variant name")).toHaveValue("Variant 2");
    expect(screen.getByRole("checkbox", { name: "Variant enabled" })).not.toBeChecked();
    expect(screen.getByText("Weight 1 · 0% expected · Disabled")).toBeVisible();

    await user.click(screen.getByRole("tab", { name: "Effect" }));
    expect(screen.getByLabelText("Queue priority")).toBeVisible();
    expect(screen.getByText(/Higher numbers are queued first when one event matches multiple effects/)).toBeVisible();
    expect(screen.queryByLabelText("Effect cooldown")).not.toBeInTheDocument();
  });

  it("leaves a draft invalid when its final enabled variant is disabled", async () => {
    const user = userEvent.setup();
    renderEditor({ api: effectApi(enabledEffect()), create: false, document: enabledEffect() });

    const enabled = await screen.findByRole("checkbox", { name: "Variant enabled" });
    expect(enabled).toBeEnabled();
    await user.click(enabled);

    expect(screen.getByText(/Enable at least one variant/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });
});

function renderEditor(options: {
  readonly api: ScreenEffectsApi;
  readonly create: boolean;
  readonly document?: ScreenEffectDocument;
  readonly managementApi?: ManagementApi;
}) {
  render(<DirtyNavigationProvider><ScreenEffectEditor
    api={options.api}
    assetApi={assetApi()}
    audioApi={audioApi()}
    create={options.create}
    effectId={options.document?.id ?? "effect-new"}
    generateId={(prefix) => `${prefix}-new`}
    managementApi={options.managementApi ?? managementApi()}
    onBack={() => {}}
  /></DirtyNavigationProvider>);
}

function effectApi(document = enabledEffect(false)): ScreenEffectsApi {
  return {
    ...createStoryEffectSets([document.id]),
    list: vi.fn(async () => [document]),
    listBrowserSources: vi.fn(async () => []),
    getModuleEnabled: vi.fn(async () => true),
    setModuleEnabled: vi.fn(async (enabled) => enabled),
    createBrowserSource: vi.fn(async (source) => source),
    regenerateBrowserSource: vi.fn(async (source) => source),
    get: vi.fn(async () => document),
    create: vi.fn(async (candidate) => candidate),
    update: vi.fn(async (_id, candidate) => candidate),
    remove: vi.fn(async () => {}),
    test: vi.fn(async (effectId, variantId) => ({ effectId, occurrenceId: `occurrence-${variantId}`, status: "queued" as const }))
  };
}

function enabledEffect(enabled = true): ScreenEffectDocument {
  const draft = createScreenEffectDocument({ id: "effect-one", name: "Effect one", defaultVariantId: "variant-one" });
  return screenEffectDocumentSchema.parse({
    ...draft,
    enabled,
    variants: [{
      ...draft.variants[0],
      visual: { mediaType: "video", assetId: "video-one", layout: { x: 0, y: 0, width: 1920, height: 1080, zIndex: 0 }, playEmbeddedAudio: true, audioVolume: 0.5 },
      sound: { assetId: "tone-one", volume: 0.6 },
      outputs: { browserSource: true, deviceRouteIds: ["headphones"] },
      visualOutputs: { browserSource: true, desktop: false }
    }]
  });
}

function effectWithWeightedVariant(): ScreenEffectDocument {
  const base = enabledEffect(false);
  return screenEffectDocumentSchema.parse({
    ...base,
    variants: [
      base.variants[0],
      {
        ...base.variants[0],
        id: "variant-two",
        name: "Alternate",
        enabled: true
      }
    ]
  });
}

const assets: readonly AssetLibraryItem[] = [
  asset("image-one", "Image one", "image"),
  asset("video-one", "Video one", "video"),
  asset("tone-one", "Tone one", "audio")
];

function asset(id: string, displayName: string, mediaType: "image" | "video" | "audio"): AssetLibraryItem {
  return {
    id, displayName, mediaType, originalFileName: `${id}.bin`, mimeType: mediaType === "image" ? "image/png" : mediaType === "video" ? "video/mp4" : "audio/mpeg",
    sizeBytes: 100, width: null, height: null, durationMs: null, tags: [], health: "available", createdAt: "2026-09-13T12:00:00.000Z", updatedAt: "2026-09-13T12:00:00.000Z",
    usage: { assetId: id, totalUsageCount: 0, usages: [] }
  };
}

function managementApi(overrides: Partial<ManagementApi> = {}): ManagementApi {
  return {
    listAssetLibraryItems: vi.fn(async () => assets),
    getTwitchStatus: vi.fn(async () => ({ connected: false, authorizationState: "disconnected", missingScopes: [], account: null })),
    getTwitchCustomRewards: vi.fn(async () => ({ rewards: [] })),
    listRegisteredProviders: vi.fn(async () => []),
    getStreamerBotSubscriptions: vi.fn(async () => { throw new Error("not configured"); }),
    ...overrides
  } as unknown as ManagementApi;
}

function audioApi(): AudioApi {
  return {
    getStatus: vi.fn(async () => ({ capability: { available: true, devices: [], reason: null, nextStep: null }, muted: false, routes: [{ route: { id: "headphones", name: "Headphones", deviceId: "device-one", deviceLabel: "Headphones" }, state: "ready" as const }] })),
    createRoute: vi.fn(), updateRoute: vi.fn(), deleteRoute: vi.fn(), testRoute: vi.fn(), retry: vi.fn()
  } as unknown as AudioApi;
}

function assetApi(): AssetApi {
  return {
    listAssets: vi.fn(async () => []), importAsset: vi.fn(), ...createTestMediaPreviewApi(), getAssetFile: vi.fn(async () => new Blob()), replaceAsset: vi.fn()
  };
}
