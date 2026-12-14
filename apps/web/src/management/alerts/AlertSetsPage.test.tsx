import { sceneOutputCanvas } from "@stream-jams/core";
import { renderManagement as render } from "../../test-support/render-management.js";
import {
  compatibilityAlertTextBoxStyle,
  compatibilityAlertTextStyle,
  type AlertEditorDocument,
  type AlertSetActivationImpact,
  type AlertSetDetail,
  type AlertSetOverview,
  type StreamEventType,
  type TwitchCustomReward
} from "@stream-jams/core";
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ManagementApi } from "../management-api.js";
import { ManagementHttpError } from "../management-http-client.js";
import { AlertSetsPage } from "./AlertSetsPage.js";

describe("AlertSetsPage", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    window.history.replaceState(null, "", window.location.pathname);
  });
  it("loads the active set with browser-source status and masked keys", async () => {
    const api = alertSetsApi();
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={api} onEditAlert={vi.fn()} />);

    expect(await screen.findByRole("region", { name: "Default alert set" })).toBeInTheDocument();
    expect(screen.getByText("One live URL per target profile.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Expand browser sources" }));
    expect(screen.queryByRole("textbox", { name: "Landscape browser source" })).not.toBeInTheDocument();
    const landscapeSource = screen.getByRole("article", { name: "Landscape browser source" });
    expect(within(landscapeSource).getByText("Ready")).toBeInTheDocument();
    expect(within(landscapeSource).queryByText(/Profile (?:enabled|disabled)/u)).not.toBeInTheDocument();
    expect(within(landscapeSource).getByText("Listening now")).toBeInTheDocument();
    expect(within(landscapeSource).getByText("1920 x 1080")).toBeInTheDocument();
    expect(within(landscapeSource).getByText(/Add a Browser source in OBS at 1920 x 1080/)).toBeInTheDocument();
    const verticalSource = screen.getByRole("article", { name: "Vertical browser source" });
    expect(within(verticalSource).getByText("Needs setup")).toBeInTheDocument();
    expect(within(verticalSource).queryByText(/Profile (?:enabled|disabled)/u)).not.toBeInTheDocument();
    expect(within(verticalSource).getByText("Not listening. No connection recorded.")).toBeInTheDocument();
    expect(within(verticalSource).getByText("1080 x 1920")).toBeInTheDocument();
    expect(screen.queryByText("4 alerts need review")).not.toBeInTheDocument();
    const controls = screen.getByLabelText("Module controls");
    const outputs = screen.getByRole("region", { name: "Browser sources" });
    expect(controls.compareDocumentPosition(outputs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(outputs.compareDocumentPosition(screen.getByRole("region", { name: "Alert sets" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows explicit alert module enablement and confirms disabling it", async () => {
    const api = alertSetsApi();
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={api} onEditAlert={vi.fn()} />);

    expect(await screen.findByText("Module enabled")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Disable Alerts module" }));
    const dialog = screen.getByRole("dialog", { name: "Disable Alerts module?" });
    await user.click(within(dialog).getByRole("button", { name: "Confirm change" }));

    await waitFor(() => expect(api.setOverlayModuleEnabled).toHaveBeenCalledWith("alerts", false));
    expect(screen.getByText("Module disabled")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enable Alerts module" })).toBeInTheDocument();
  });

  it("reveals and hides browser-source URLs without changing keys", async () => {
    const api = alertSetsApi();
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={api} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Expand browser sources" }));
    const landscapeSource = screen.getByRole("article", { name: "Landscape browser source" });
    await user.click(screen.getByRole("button", { name: "Reveal Landscape URL" }));
    expect(screen.getByRole("textbox", { name: "Landscape browser source" })).toHaveValue(
      "http://127.0.0.1:39187/overlay/modules/alerts/live/ovl_landscape?profile=landscape"
    );
    await user.click(screen.getByRole("button", { name: "Hide Landscape URL" }));
    expect(screen.queryByRole("textbox", { name: "Landscape browser source" })).not.toBeInTheDocument();
    expect(landscapeSource.querySelector("code")).toBeInTheDocument();
    expect(api.createOverlayOutputKey).not.toHaveBeenCalled();
    expect(api.regenerateOverlayOutputKey).not.toHaveBeenCalled();
  });

  it("supports starter review and quick enable", async () => {
    const api = alertSetsApi();
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={api} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Enable New follower" }));
    expect(api.setManagedAlertEnabled).toHaveBeenCalledWith("alert-follow", true);
    await user.click(screen.getByRole("button", { name: "Mark starter review done" }));
    expect(api.markStarterAlertSetReviewComplete).toHaveBeenCalledWith("set-default");
  });

  it("shows only retry when the initial alert-set load fails", async () => {
    const reportError = vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();
    const listAlertSets = vi.fn()
      .mockRejectedValueOnce(new Error("Local service unavailable"))
      .mockResolvedValue([overview()]);
    const api = alertSetsApi({ listAlertSets });

    render(<AlertSetsPage managementApi={api} onEditAlert={vi.fn()} />);

    expect(await screen.findByText("Alert sets could not be loaded")).toBeVisible();
    expect(screen.getByRole("button", { name: "Retry loading alert sets" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Create set" })).not.toBeInTheDocument();
    expect(screen.queryByText("No alert sets")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry loading alert sets" }));
    expect(await screen.findByRole("button", { name: "Create set" })).toBeInTheDocument();
    expect(listAlertSets).toHaveBeenCalledTimes(2);
    reportError.mockRestore();
  });

  it("keeps browser sources outside alert-set management and collapses its details by default", async () => {
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi()} onEditAlert={vi.fn()} />);

    const browserSources = await screen.findByRole("region", { name: "Browser sources" });
    expect(browserSources).toHaveClass("browser-sources-panel");
    const alertSets = screen.getByRole("region", { name: "Alert sets" });
    expect(alertSets).not.toContainElement(browserSources);
    expect(within(browserSources).getByText("1 ready")).toBeInTheDocument();
    expect(within(browserSources).getByText("1 needs setup")).toBeInTheDocument();
    expect(within(browserSources).getByRole("button", { name: "Expand browser sources" })).toHaveAttribute("aria-expanded", "false");
    expect(within(browserSources).queryByRole("article", { name: "Landscape browser source" })).not.toBeInTheDocument();

    await user.click(within(browserSources).getByRole("button", { name: "Expand browser sources" }));

    expect(await within(browserSources).findByRole("button", { name: "Collapse browser sources" })).toHaveAttribute("aria-expanded", "true");
    expect(within(browserSources).getByRole("article", { name: "Landscape browser source" })).toBeInTheDocument();
    const selectedSet = screen.getByRole("region", { name: "Default alert set" });
    expect(alertSets).toContainElement(selectedSet);
    expect(within(selectedSet).getByRole("button", { name: "Collapse Default" })).toHaveAttribute("aria-expanded", "true");
    expect(within(selectedSet).getByRole("button", { name: "Rename Default" })).toBeInTheDocument();
    expect(within(selectedSet).getByRole("button", { name: "Duplicate Default" })).toBeInTheDocument();
    expect(within(selectedSet).getByRole("button", { name: "Delete Default" })).toBeDisabled();
    expect(within(selectedSet).getByRole("button", { name: "Edit New follower" })).toBeInTheDocument();
    expect(within(selectedSet).getByText("1 blocker")).toBeInTheDocument();
    expect(within(selectedSet).queryByText("4 alerts need review")).not.toBeInTheDocument();
    expect(within(selectedSet).getAllByText("Needs review").length).toBeGreaterThan(0);
    expect(screen.queryByText("Active set")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Validation" })).not.toBeInTheDocument();

    await user.click(within(selectedSet).getByRole("button", { name: "Collapse Default" }));

    expect(within(selectedSet).queryByRole("button", { name: "Edit New follower" })).not.toBeInTheDocument();
    expect(within(selectedSet).getByRole("button", { name: "Expand Default" })).toHaveAttribute("aria-expanded", "false");
    expect(within(selectedSet).getByText("1 blocker")).toBeInTheDocument();
    expect(within(selectedSet).queryByText("4 alerts need review")).not.toBeInTheDocument();
  });

  it("omits the setup warning when every browser-source URL is ready", async () => {
    const source = detail();
    const vertical = source.browserSources[1]!;
    const readyDetail: AlertSetDetail = {
      ...source,
      browserSources: [
        source.browserSources[0]!,
        {
          ...vertical,
          keyId: "key-vertical",
          url: "http://127.0.0.1:39187/overlay/modules/alerts/live/ovl_vertical?profile=vertical",
          copyableUrlStatus: "available"
        }
      ]
    };

    render(<AlertSetsPage managementApi={alertSetsApi({ getAlertSet: vi.fn(async () => readyDetail) })} onEditAlert={vi.fn()} />);

    const browserSources = await screen.findByRole("region", { name: "Browser sources" });
    expect(within(browserSources).getByText("2 ready")).toBeInTheDocument();
    expect(within(browserSources).queryByText(/needs setup/u)).not.toBeInTheDocument();
  });

  it("expands browser sources when targeted by the route hash", async () => {
    window.history.replaceState(null, "", "#browser-sources");
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });

    render(<AlertSetsPage managementApi={alertSetsApi()} onEditAlert={vi.fn()} />);

    const browserSources = await screen.findByRole("region", { name: "Browser sources" });
    expect(await within(browserSources).findByRole("button", { name: "Collapse browser sources" })).toHaveAttribute("aria-expanded", "true");
    expect(within(browserSources).getByRole("article", { name: "Landscape browser source" })).toBeInTheDocument();
    window.history.replaceState(null, "", window.location.pathname);
  });

  it("sends a saved alert test from the row after explicit profile selection", async () => {
    const source = detail();
    source.inventory = source.inventory.map((candidate) => candidate.id === "alert-follow"
      ? { ...candidate, targetProfileIds: ["landscape", "vertical"] }
      : candidate);
    source.browserSources = source.browserSources.map((entry) => ({ ...entry, connectionState: "disconnected" as const }));
    const saved = editorDocument();
    saved.targetProfiles = saved.targetProfiles.map((profile) => ({ ...profile, enabled: true, reviewState: "ready" as const }));
    const getAlertEditorDocument = vi.fn(async () => saved);
    const sendSavedAlertTest = vi.fn(async (_alertId, request) => ({
      status: "queued" as const,
      targetProfileId: request.targetProfileId,
      referenceId: "ref-inline-test",
      deliveredDestinations: [], unavailableDestinations: [],
      test: true as const
    }));
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({
      listAlertSets: vi.fn(async () => [source.overview]),
      getAlertSet: vi.fn(async () => source),
      getAlertEditorDocument,
      sendSavedAlertTest
    })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Test saved New follower" }));
    await user.click(await screen.findByRole("button", { name: "Send New follower saved test to Vertical" }));

    await waitFor(() => expect(sendSavedAlertTest).toHaveBeenCalledWith("alert-follow", {
      targetProfileId: "vertical",
      samplePayload: { userName: "James" },
      includeAudio: true,
      includeTts: true
    }));
    expect(sendSavedAlertTest.mock.calls[0]?.[1]).not.toHaveProperty("document");
    expect(getAlertEditorDocument).toHaveBeenCalledWith("alert-follow");
    expect(screen.getByText("Test queued on Vertical. Reference ref-inline-test.").closest(".management-toast")).toHaveClass("management-toast--success");
  });

  it("shows the Test saved routing summary as a tooltip on keyboard focus", async () => {
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({ getAlertSet: vi.fn(async () => detail()) })} onEditAlert={vi.fn()} />);
    await screen.findByRole("button", { name: "Test saved New follower" });
    while (document.activeElement !== screen.getByRole("button", { name: "Test saved New follower" })) await user.tab();
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/Saved input · Browser/u);
  });

  it("warns visibly and accessibly that Test saved plays on live sources", async () => {
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({ getAlertSet: vi.fn(async () => detail()) })} onEditAlert={vi.fn()} />);
    const button = await screen.findByRole("button", { name: "Test saved New follower" });
    expect(screen.getByText("Test saved plays on your live sources and OBS, including audio and TTS.")).toBeVisible();
    expect(button).toHaveAccessibleDescription(/^Plays on your live sources and OBS · .*Audio and TTS included$/u);
    while (document.activeElement !== button) await user.tab();
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/^Plays on your live sources and OBS/u);
  });

  it("keeps the saved Landscape profile selected when only the desktop overlay is available", async () => {
    const source = detail();
    source.browserSources = source.browserSources.map((entry) => entry.targetProfileId === "landscape"
      ? { ...entry, connectionState: "disconnected" as const }
      : entry);
    const saved = editorDocument();
    saved.targetProfiles = saved.targetProfiles.map((profile) => profile.id === "landscape"
      ? profile
      : { ...profile, enabled: false, reviewState: "needs-review" as const });
    const sendSavedAlertTest = vi.fn(async (_alertId, request) => ({
      status: "queued" as const,
      targetProfileId: request.targetProfileId,
      referenceId: "ref-desktop-test",
      deliveredDestinations: [{ kind: "desktop-overlay" as const, id: "desktop:primary", name: "Desktop Overlay" }],
      unavailableDestinations: [],
      test: true as const
    }));
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({
      getAlertSet: vi.fn(async () => source),
      getAlertEditorDocument: vi.fn(async () => saved),
      sendSavedAlertTest
    })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Test saved New follower" }));

    await waitFor(() => expect(sendSavedAlertTest).toHaveBeenCalledWith("alert-follow", expect.objectContaining({
      targetProfileId: "landscape"
    })));
    // The routing summary is the Test saved button's tooltip and accessible description.
    expect(screen.getByRole("button", { name: "Test saved New follower" })).toHaveAccessibleDescription(/Desktop Landscape when ready/u);
    expect(screen.getByText("Test queued on Desktop Overlay. Reference ref-desktop-test.")).toBeVisible();
  });

  it("keeps the text-only sample separate from saved delivery and secondary actions", async () => {
    const api = alertSetsApi();
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={api} onEditAlert={vi.fn()} />);

    const row = await screen.findByRole("row", { name: /New follower/u });
    expect(within(row).getByRole("button", { name: "Test saved New follower" })).toBeVisible();
    expect(within(row).queryByRole("menuitem", { name: "Sample message New follower" })).not.toBeInTheDocument();
    expect(within(row).queryByRole("menuitem", { name: "Add variation to New follower" })).not.toBeInTheDocument();

    const more = within(row).getByRole("button", { name: "More actions for New follower" });
    await user.click(more);
    const menu = await screen.findByRole("menu", { name: "More actions for New follower" });
    expect(row).not.toContainElement(menu);
    await waitFor(() => expect(within(menu).getByRole("menuitem", { name: "Sample message New follower" })).toHaveFocus());
    await user.keyboard("{ArrowDown}");
    expect(within(menu).getByRole("menuitem", { name: "Add variation to New follower" })).toHaveFocus();
    await user.keyboard("{End}{Escape}");
    expect(screen.queryByRole("menu", { name: "More actions for New follower" })).not.toBeInTheDocument();
    expect(more).toHaveFocus();
    await user.click(more);
    const reopenedMenu = await screen.findByRole("menu", { name: "More actions for New follower" });
    await user.click(within(reopenedMenu).getByRole("menuitem", { name: "Sample message New follower" }));

    const dialog = screen.getByRole("dialog", { name: "Sample message for New follower" });
    expect(dialog).toHaveTextContent("sample text, not the rendered alert design");
    expect(api.sendSavedAlertTest).not.toHaveBeenCalled();
    expect(api.sendAlertEditorTest).not.toHaveBeenCalled();
  });

  it("sends saved device audio without inventing a ready browser profile", async () => {
    const source = detail();
    source.inventory = source.inventory.map((row) => ({ ...row, targetProfileIds: [] }));
    const saved = editorDocument();
    saved.outputs = { browserSource: false, deviceRouteIds: ["private"] };
    saved.targetProfiles = saved.targetProfiles.map((profile) => ({ ...profile, enabled: false, reviewState: "needs-review" as const }));
    const api = alertSetsApi({ getAlertSet: vi.fn(async () => source), getAlertEditorDocument: vi.fn(async () => saved) });
    render(<AlertSetsPage managementApi={api} onEditAlert={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Test saved New follower" }));
    await waitFor(() => expect(api.sendSavedAlertTest).toHaveBeenCalledWith("alert-follow", expect.objectContaining({ targetProfileId: null, includeAudio: true, includeTts: true })));
    expect(vi.mocked(api.sendSavedAlertTest).mock.calls[0]?.[1]).not.toHaveProperty("document");
    expect(api.sendAlertEditorTest).not.toHaveBeenCalled();
  });

  it("links a failed inline alert test to the server Diagnostics record", async () => {
    const sendSavedAlertTest = vi.fn(async () => {
      throw new ManagementHttpError(
        "Finish reviewing and enable the landscape profile before sending it to an output. "
        + "(ALERT_EDITOR_TEST_BLOCKED, err_inline_test_blocked)",
        "ALERT_EDITOR_TEST_BLOCKED",
        "err_inline_test_blocked"
      );
    });
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({ sendSavedAlertTest })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Test saved New follower" }));
    await user.click(await screen.findByRole("button", { name: "Send New follower saved test to Landscape" }));

    expect(await screen.findByText("err_inline_test_blocked")).toBeVisible();
    expect(screen.getByRole("link", { name: "Open Diagnostics" })).toHaveAttribute(
      "href",
      "/manage/diagnostics?reference=err_inline_test_blocked"
    );
  });

  it("creates an alert from the global action, stays on Alert Sets, and focuses the refreshed row", async () => {
    const source = detail();
    const created = {
      ...source.inventory[0]!,
      id: "alert-cheer",
      eventType: "cheer" as const,
      name: "New cheer",
      previewText: "Thanks for the cheer, {actor.displayName}!"
    };
    const createAlert = vi.fn(async () => created);
    const getAlertSet = vi.fn<AlertSetsApi["getAlertSet"]>()
      .mockResolvedValueOnce(source)
      .mockResolvedValue({ ...source, inventory: [...source.inventory, created] });
    const onEditAlert = vi.fn();
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({ createAlert, getAlertSet })} onEditAlert={onEditAlert} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    expect(within(dialog).queryByRole("radio", { name: "Clean Signal" })).not.toBeInTheDocument();
    expect(within(dialog).queryByText("Choose a starting look")).not.toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "cheer");
    expect(within(dialog).getByLabelText("Alert name")).toHaveValue("New cheer");
    await user.click(within(dialog).getByRole("button", { name: "Create alert" }));

    await waitFor(() => expect(createAlert).toHaveBeenCalledWith("set-default", {
      eventType: "cheer",
      name: "New cheer"
    }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit New cheer" })).toHaveFocus());
    expect(onEditAlert).not.toHaveBeenCalled();
  });

  it("creates a Streamer.bot event alert with its exact identity and shows missing subscription setup", async () => {
    const source = detail();
    const identity = { providerKind: "streamerbot" as const, sourceKey: "General", eventType: "Custom" };
    const created = {
      ...source.inventory[0]!,
      id: "alert-external",
      providerKind: "streamerbot" as const,
      eventType: "external_event",
      name: "Custom event",
      conditions: [],
      previewText: "{summary}",
      externalIdentity: identity,
      externalIdentitySubscribed: false
    };
    const createAlert = vi.fn(async () => created);
    const getAlertSet = vi.fn<AlertSetsApi["getAlertSet"]>()
      .mockResolvedValueOnce(source)
      .mockResolvedValue({ ...source, inventory: [...source.inventory, created] });
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({ createAlert, getAlertSet })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "external_event");
    expect(within(dialog).getByRole("button", { name: "Create alert" })).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Streamer.bot source"), " General ");
    expect(within(dialog).getByRole("button", { name: "Create alert" })).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Streamer.bot event type"), "Custom");
    await user.clear(within(dialog).getByLabelText("Alert name"));
    await user.type(within(dialog).getByLabelText("Alert name"), "Custom event");
    await user.click(within(dialog).getByRole("button", { name: "Create alert" }));

    await waitFor(() => expect(createAlert).toHaveBeenCalledWith("set-default", {
      eventType: "external_event",
      name: "Custom event",
      externalIdentity: identity
    }));
    const row = (await screen.findByRole("button", { name: "Edit Custom event" })).closest("tr")!;
    expect(within(row).getByText("Streamer.bot General · Custom")).toBeVisible();
    expect(within(row).getByText(/No event source subscribes to this event/u)).toBeVisible();
    expect(within(row).getByRole("link", { name: "Open Event sources" })).toHaveAttribute("href", "/manage/event-sources");
  });

  it("loads Twitch rewards when channel-point creation opens without reloading on controlled rerenders", async () => {
    const getTwitchCustomRewards = vi.fn(async () => ({ rewards: twitchRewards() }));
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({ getTwitchCustomRewards })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "channel_point_redemption");

    expect(await within(dialog).findByText("3 custom rewards loaded.")).toBeVisible();
    expect(getTwitchCustomRewards).toHaveBeenCalledOnce();

    await user.clear(within(dialog).getByLabelText("Alert name"));
    await user.paste("Shared hydration");
    await user.click(within(dialog).getByRole("radio", { name: "Selected rewards" }));

    expect(getTwitchCustomRewards).toHaveBeenCalledOnce();
  });

  it("submits two selected rewards in one channel-point alert payload", async () => {
    const createAlert = vi.fn(async (_setId, input) => ({
      ...detail().inventory[3]!,
      id: "alert-shared-rewards",
      name: input.name
    }));
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({
      createAlert,
      getTwitchCustomRewards: vi.fn(async () => ({ rewards: twitchRewards() }))
    })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "channel_point_redemption");
    await within(dialog).findByText("3 custom rewards loaded.");
    await user.clear(within(dialog).getByLabelText("Alert name"));
    await user.paste("Shared hydration");
    await user.click(within(dialog).getByRole("radio", { name: "Selected rewards" }));
    await user.click(within(dialog).getByRole("checkbox", { name: /Hydrate/u }));
    await user.click(within(dialog).getByRole("checkbox", { name: /Stretch/u }));
    await user.click(within(dialog).getByRole("button", { name: "Create alert" }));

    await waitFor(() => expect(createAlert).toHaveBeenCalledWith("set-default", {
      eventType: "channel_point_redemption",
      name: "Shared hydration",
      channelPointRewardSelection: {
        mode: "selected",
        rewardIds: ["reward-hydrate", "reward-stretch"]
      }
    }));
  });

  it("submits catch-all reward intent for channel-point alerts", async () => {
    const createAlert = vi.fn(async () => detail().inventory[3]!);
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({
      createAlert,
      getTwitchCustomRewards: vi.fn(async () => ({ rewards: [] }))
    })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "channel_point_redemption");
    await within(dialog).findByText("No custom rewards are available for this channel.");
    await user.click(within(dialog).getByRole("button", { name: "Create alert" }));

    await waitFor(() => expect(createAlert).toHaveBeenCalledWith("set-default", {
      eventType: "channel_point_redemption",
      name: "Custom reward",
      channelPointRewardSelection: { mode: "all" }
    }));
  });

  it("selects only the reward IDs in the current catalog snapshot", async () => {
    const createAlert = vi.fn(async () => detail().inventory[3]!);
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({
      createAlert,
      getTwitchCustomRewards: vi.fn(async () => ({ rewards: twitchRewards().slice(0, 2) }))
    })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "channel_point_redemption");
    await within(dialog).findByText("2 custom rewards loaded.");
    await user.click(within(dialog).getByRole("button", { name: "Select all currently listed" }));
    await user.click(within(dialog).getByRole("button", { name: "Create alert" }));

    await waitFor(() => expect(createAlert).toHaveBeenCalledWith("set-default", expect.objectContaining({
      channelPointRewardSelection: {
        mode: "selected",
        rewardIds: ["reward-hydrate", "reward-stretch"]
      }
    })));
  });

  it("requires at least one reward in selected mode", async () => {
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({
      getTwitchCustomRewards: vi.fn(async () => ({ rewards: twitchRewards() }))
    })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "channel_point_redemption");
    await within(dialog).findByText("3 custom rewards loaded.");
    await user.click(within(dialog).getByRole("radio", { name: "Selected rewards" }));

    expect(within(dialog).getByText("Select at least one reward before saving this alert.")).toBeVisible();
    expect(within(dialog).getByRole("button", { name: "Create alert" })).toBeDisabled();
  });

  it("preserves name and reward selection when catalog refresh fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const getTwitchCustomRewards = vi.fn()
      .mockResolvedValueOnce({ rewards: twitchRewards() })
      .mockRejectedValueOnce(new Error("Twitch unavailable"));
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({ getTwitchCustomRewards })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "channel_point_redemption");
    await within(dialog).findByText("3 custom rewards loaded.");
    await user.clear(within(dialog).getByLabelText("Alert name"));
    await user.type(within(dialog).getByLabelText("Alert name"), "Shared hydration");
    await user.click(within(dialog).getByRole("radio", { name: "Selected rewards" }));
    await user.click(within(dialog).getByRole("checkbox", { name: /Hydrate/u }));
    await user.click(within(dialog).getByRole("button", { name: "Refresh rewards" }));

    expect(await within(dialog).findByText("Twitch rewards could not be loaded")).toBeVisible();
    expect(within(dialog).getByLabelText("Alert name")).toHaveValue("Shared hydration");
    expect(within(dialog).getByRole("radio", { name: "Selected rewards" })).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: /Hydrate/u })).toBeChecked();
  });

  it("omits reward intent after switching from channel-point creation to Raid", async () => {
    const createAlert = vi.fn(async () => detail().inventory[1]!);
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({
      createAlert,
      getTwitchCustomRewards: vi.fn(async () => ({ rewards: twitchRewards() }))
    })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "channel_point_redemption");
    await within(dialog).findByText("3 custom rewards loaded.");
    await user.click(within(dialog).getByRole("radio", { name: "Selected rewards" }));
    await user.click(within(dialog).getByRole("checkbox", { name: /Hydrate/u }));
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "raid");
    await user.click(within(dialog).getByRole("button", { name: "Create alert" }));

    await waitFor(() => expect(createAlert).toHaveBeenCalledWith("set-default", {
      eventType: "raid",
      name: "New raid"
    }));
  });

  it("resets reward coverage to catch-all whenever Add alert reopens", async () => {
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({
      getTwitchCustomRewards: vi.fn(async () => ({ rewards: twitchRewards() }))
    })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    let dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "channel_point_redemption");
    await within(dialog).findByText("3 custom rewards loaded.");
    await user.click(within(dialog).getByRole("radio", { name: "Selected rewards" }));
    await user.click(within(dialog).getByRole("checkbox", { name: /Hydrate/u }));
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: "Add alert" }));
    dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "channel_point_redemption");

    expect(within(dialog).getByRole("radio", { name: "Every custom reward, including future rewards" })).toBeChecked();
  });

  it("warns about an enabled overlapping reward alert without blocking creation", async () => {
    const source = detail();
    source.inventory = source.inventory.map((candidate) => candidate.id === "alert-reward"
      ? {
          ...candidate,
          enabled: true,
          conditions: [{ field: "channelPointReward" as const, operator: "oneOf" as const, value: ["reward-hydrate"] }]
        }
      : candidate);
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({
      listAlertSets: vi.fn(async () => [source.overview]),
      getAlertSet: vi.fn(async () => source),
      getTwitchCustomRewards: vi.fn(async () => ({ rewards: twitchRewards() }))
    })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "channel_point_redemption");
    await within(dialog).findByText("3 custom rewards loaded.");
    await user.click(within(dialog).getByRole("radio", { name: "Selected rewards" }));
    await user.click(within(dialog).getByRole("checkbox", { name: /Hydrate/u }));

    expect(within(dialog).getByRole("note", { name: "Potential overlapping alerts" })).toHaveTextContent("Custom reward");
    expect(within(dialog).getByRole("button", { name: "Create alert" })).toBeEnabled();
  });

  it("loads reward titles once for inventory condition summaries", async () => {
    const source = detail();
    source.inventory = source.inventory.map((candidate) => candidate.id === "alert-reward" ? {
      ...candidate,
      conditions: [{ field: "channelPointReward" as const, operator: "oneOf" as const, value: ["reward-hydrate"] }]
    } : candidate);
    const getTwitchCustomRewards = vi.fn(async () => ({ rewards: twitchRewards() }));
    render(<AlertSetsPage managementApi={alertSetsApi({
      listAlertSets: vi.fn(async () => [source.overview]),
      getAlertSet: vi.fn(async () => source),
      getTwitchCustomRewards
    })} onEditAlert={vi.fn()} />);

    expect(await screen.findByText("Channel point reward is one of Hydrate")).toBeVisible();
    expect(getTwitchCustomRewards).toHaveBeenCalledOnce();
  });

  it("keeps an unavailable reward ID visible when the catalog cannot load", async () => {
    const source = detail();
    source.inventory = source.inventory.map((candidate) => candidate.id === "alert-reward" ? {
      ...candidate,
      conditions: [{ field: "channelPointReward" as const, operator: "oneOf" as const, value: ["reward-retired"] }]
    } : candidate);
    const getTwitchCustomRewards = vi.fn(async () => { throw new Error("Twitch unavailable"); });
    render(<AlertSetsPage managementApi={alertSetsApi({
      listAlertSets: vi.fn(async () => [source.overview]),
      getAlertSet: vi.fn(async () => source),
      getTwitchCustomRewards
    })} onEditAlert={vi.fn()} />);

    expect(await screen.findByText("Channel point reward is one of Unavailable reward")).toBeVisible();
    expect(screen.getByText("Reward ID: reward-retired")).toBeVisible();
    await waitFor(() => expect(getTwitchCustomRewards).toHaveBeenCalledOnce());
  });

  it("cancels Add alert without sending a create request", async () => {
    const createAlert = vi.fn();
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({ createAlert })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "raid");
    await user.type(within(dialog).getByLabelText("Alert name"), "Canceled raid");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog", { name: "Add alert" })).not.toBeInTheDocument();
    expect(createAlert).not.toHaveBeenCalled();
  });

  it("reveals and focuses a created alert when the active filters would hide it", async () => {
    const source = detail();
    const created = {
      ...source.inventory[0]!,
      id: "alert-filtered-cheer",
      eventType: "cheer" as const,
      name: "Filtered cheer",
      enabled: false
    };
    const getAlertSet = vi.fn<AlertSetsApi["getAlertSet"]>()
      .mockResolvedValueOnce(source)
      .mockResolvedValue({ ...source, inventory: [...source.inventory, created] });
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({
      createAlert: vi.fn(async () => created),
      getAlertSet
    })} onEditAlert={vi.fn()} />);

    await user.selectOptions(await screen.findByLabelText("Status"), "enabled");
    await user.click(screen.getByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "cheer");
    await user.clear(within(dialog).getByLabelText("Alert name"));
    await user.type(within(dialog).getByLabelText("Alert name"), created.name);
    await user.click(within(dialog).getByRole("button", { name: "Create alert" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Edit Filtered cheer" })).toHaveFocus());
    expect(screen.getByLabelText("Status")).toHaveValue("all");
  });

  it("renders canonical event disclosures, unknown events, and labelled orphan variations", async () => {
    const user = userEvent.setup();
    const source = detail();
    const follow = source.inventory[0]!;
    source.inventory = [
      follow,
      { ...follow, id: "follow-second", name: "Second follow" },
      { ...follow, id: "follow-vip", parentAlertId: follow.id, kind: "variation", name: "VIP follow" },
      { ...follow, id: "follow-orphan", parentAlertId: "missing-follow", kind: "variation", name: "Orphan follow" },
      ...source.inventory.slice(1),
      { ...follow, id: "future-default", eventType: "future_provider_event", name: "Future event" }
    ];
    source.overview = {
      ...source.overview,
      validationIssues: [
        { ...issue("follow-warning", "warning", "FOLLOW_WARNING", "Review follow alerts."), eventType: "follow" }
      ]
    };

    render(<AlertSetsPage managementApi={alertSetsApi({
      listAlertSets: vi.fn(async () => [source.overview]),
      getAlertSet: vi.fn(async () => source)
    })} onEditAlert={vi.fn()} />);

    const followToggle = await screen.findByRole("button", { name: "Collapse Follow alerts" });
    expect(followToggle).toHaveAttribute("aria-expanded", "true");
    expect(followToggle).toHaveTextContent("2 defaults");
    expect(followToggle).toHaveTextContent("2 variations");
    expect(followToggle).toHaveTextContent("Warning");
    const showUnused = screen.getByRole("checkbox", { name: "Show unused event types" });
    expect(showUnused).not.toBeChecked();
    expect(screen.queryByRole("button", { name: "Expand Resubscription alerts" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Collapse Future provider event alerts" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Orphan variations" })).toBeInTheDocument();
    expect(screen.getByText("Orphan follow")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enable Follow event" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add alert for Future provider event" })).not.toBeInTheDocument();
    await user.click(showUnused);
    expect(screen.getByRole("button", { name: "Expand Resubscription alerts" })).toHaveAttribute("aria-expanded", "false");
    await user.click(showUnused);
    expect(screen.queryByRole("button", { name: "Expand Resubscription alerts" })).not.toBeInTheDocument();
  });

  it("keeps disabled and invalid configured events visible while hiding unused events", async () => {
    const source = detail();
    source.overview = {
      ...source.overview,
      validationIssues: [{
        ...issue("follow-blocker", "blocker", "FOLLOW_BLOCKER", "Repair the configured follow alert."),
        alertId: source.inventory[0]!.id,
        eventType: "follow"
      }]
    };
    render(<AlertSetsPage managementApi={alertSetsApi({
      listAlertSets: vi.fn(async () => [source.overview]),
      getAlertSet: vi.fn(async () => source)
    })} onEditAlert={vi.fn()} />);

    const follow = await screen.findByRole("button", { name: "Collapse Follow alerts" });
    expect(follow).toHaveTextContent("0 enabled");
    expect(follow).toHaveTextContent("Blocker");
    expect(screen.queryByRole("button", { name: "Expand Cheer alerts" })).not.toBeInTheDocument();
  });

  it("shows a create action and unused-event access for an empty configured set", async () => {
    const source = detail();
    source.inventory = [];
    render(<AlertSetsPage managementApi={alertSetsApi({
      listAlertSets: vi.fn(async () => [source.overview]),
      getAlertSet: vi.fn(async () => source)
    })} onEditAlert={vi.fn()} />);

    expect(await screen.findByText("No alerts configured yet.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Add alert" })).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "Show unused event types" })).not.toBeChecked();
    expect(screen.queryByText("No alerts match these filters.")).not.toBeInTheDocument();
  });

  it("keeps an alert-specific blocker off sibling defaults in the same event", async () => {
    const source = detail();
    const follow = source.inventory[0]!;
    source.inventory = [
      follow,
      { ...follow, id: "follow-second", name: "Second follow" },
      ...source.inventory.slice(1)
    ];
    source.overview = {
      ...source.overview,
      validationIssues: [{
        ...issue("follow-blocker", "blocker", "FOLLOW_BLOCKER", "Fix the first follow alert."),
        eventType: "follow",
        alertId: follow.id
      }]
    };

    render(<AlertSetsPage managementApi={alertSetsApi({
      listAlertSets: vi.fn(async () => [source.overview]),
      getAlertSet: vi.fn(async () => source)
    })} onEditAlert={vi.fn()} />);

    const followGroup = await screen.findByRole("button", { name: "Collapse Follow alerts" });
    const targetedRow = screen.getByRole("button", { name: "Edit New follower" }).closest("tr");
    const siblingRow = screen.getByRole("button", { name: "Edit Second follow" }).closest("tr");

    expect(followGroup).toHaveTextContent("Blocker");
    expect(targetedRow).not.toBeNull();
    expect(within(targetedRow!).getByText("1 blocker")).toBeInTheDocument();
    expect(siblingRow).not.toBeNull();
    expect(within(siblingRow!).queryByText(/blocker/u)).not.toBeInTheDocument();
    expect(within(siblingRow!).getByText("Needs review")).toBeInTheDocument();
  });

  it("creates from an empty known event and focuses the new row without unlocking the event", async () => {
    const source = detail();
    const created = {
      ...source.inventory[0]!,
      id: "alert-resubscription",
      eventType: "resubscription" as const,
      name: "Member welcome"
    };
    const createAlert = vi.fn(async () => created);
    const getAlertSet = vi.fn<AlertSetsApi["getAlertSet"]>()
      .mockResolvedValueOnce(source)
      .mockResolvedValue({ ...source, inventory: [...source.inventory, created] });
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({ createAlert, getAlertSet })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("checkbox", { name: "Show unused event types" }));
    await user.click(screen.getByRole("button", { name: "Add alert for Resubscription" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    expect(within(dialog).getByLabelText("Event type")).toBeDisabled();
    expect(within(dialog).queryByRole("radio", { name: "Clean Signal" })).not.toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText("Alert name"));
    await user.type(within(dialog).getByLabelText("Alert name"), "Member welcome");
    await user.click(within(dialog).getByRole("button", { name: "Create alert" }));

    await waitFor(() => expect(createAlert).toHaveBeenCalledWith("set-default", {
      eventType: "resubscription",
      name: "Member welcome"
    }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit Member welcome" })).toHaveFocus());
  });

  it("restores manual disclosure state after filtering stops forcing matches open", async () => {
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi()} onEditAlert={vi.fn()} />);

    const follow = await screen.findByRole("button", { name: "Collapse Follow alerts" });
    await user.click(follow);
    expect(screen.getByRole("button", { name: "Expand Follow alerts" })).toHaveAttribute("aria-expanded", "false");

    const search = screen.getByRole("searchbox", { name: "Search" });
    await user.type(search, "New follower");
    expect(screen.getByRole("button", { name: "Collapse Follow alerts" })).toHaveAttribute("aria-expanded", "true");
    await user.clear(search);

    expect(screen.getByRole("button", { name: "Expand Follow alerts" })).toHaveAttribute("aria-expanded", "false");
  });

  it("groups the canonical event picker and selects an event from each group", async () => {
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi()} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    const picker = within(dialog).getByLabelText("Event type");
    const selections: readonly [string, StreamEventType, string][] = [
      ["Core", "cheer", "New cheer"],
      ["Subscriptions", "community_gift", "Community gift received"],
      ["Hype Train", "hype_train_progress", "Hype Train progress"],
      ["Polls", "poll_end", "Poll ended"],
      ["Predictions", "prediction_end", "Prediction ended"],
      ["Stream", "stream_online", "Stream online"]
    ];

    for (const [group, eventType, defaultName] of selections) {
      expect(dialog.querySelector(`optgroup[label="${group}"] option[value="${eventType}"]`)).not.toBeNull();
      await user.selectOptions(picker, eventType);
      expect(within(dialog).getByLabelText("Alert name")).toHaveValue(defaultName);
    }
  });

  it("nests variations under their default and supports create and duplicate commands", async () => {
    const source = detail();
    const defaultAlert = source.inventory[0]!;
    const variation = {
      ...defaultAlert,
      id: "variant-vip",
      parentAlertId: defaultAlert.id,
      kind: "variation" as const,
      name: "VIP follower"
    };
    source.inventory = [defaultAlert, variation, ...source.inventory.slice(1)];
    const createAlertVariation = vi.fn(async (_alertId, input) => ({ ...variation, id: "variant-new", name: input.name }));
    const duplicateManagedAlert = vi.fn(async () => ({ ...variation, id: "variant-copy", name: "VIP follower copy" }));
    const api = alertSetsApi({
      listAlertSets: vi.fn(async () => [source.overview]),
      getAlertSet: vi.fn(async () => source),
      createAlertVariation,
      duplicateManagedAlert
    });
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={api} onEditAlert={vi.fn()} />);

    const rows = await screen.findAllByRole("row");
    expect(rows.map((row) => row.textContent).join("|")).toMatch(/New follower.*VIP follower.*New raid/u);
    expect(screen.getByRole("row", { name: /VIP follower/u })).toHaveClass("alert-sets-page__variation-row");

    await user.click(screen.getByRole("button", { name: "More actions for New follower" }));
    await user.click(await screen.findByRole("menuitem", { name: "Add variation to New follower" }));
    const dialog = screen.getByRole("dialog", { name: "Add variation to New follower" });
    await user.clear(within(dialog).getByLabelText("Variation name"));
    await user.type(within(dialog).getByLabelText("Variation name"), "Large follower");
    await user.click(within(dialog).getByRole("button", { name: "Create variation" }));
    await waitFor(() => expect(createAlertVariation).toHaveBeenCalledWith("alert-follow", { name: "Large follower" }));

    await user.click(screen.getByRole("button", { name: "More actions for VIP follower" }));
    await user.click(await screen.findByRole("menuitem", { name: "Duplicate VIP follower" }));
    await waitFor(() => expect(duplicateManagedAlert).toHaveBeenCalledWith("variant-vip"));
  });

  it("requires consequence confirmation before resetting or deleting an alert", async () => {
    const resetManagedAlert = vi.fn(async () => detail().inventory[0]!);
    const deleteManagedAlert = vi.fn(async () => undefined);
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({ resetManagedAlert, deleteManagedAlert })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "More actions for New follower" }));
    await user.click(await screen.findByRole("menuitem", { name: "Reset New follower" }));
    const resetDialog = screen.getByRole("dialog", { name: "Reset New follower?" });
    expect(resetDialog).toHaveTextContent("return to the event default");
    await user.click(within(resetDialog).getByRole("button", { name: "Reset alert" }));
    await waitFor(() => expect(resetManagedAlert).toHaveBeenCalledWith("alert-follow", true));

    await user.click(screen.getByRole("button", { name: "More actions for New follower" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete New follower" }));
    const deleteDialog = screen.getByRole("dialog", { name: "Delete New follower?" });
    expect(deleteDialog).toHaveTextContent("all of its variations");
    await user.click(within(deleteDialog).getByRole("button", { name: "Delete alert" }));
    await waitFor(() => expect(deleteManagedAlert).toHaveBeenCalledWith("alert-follow", true));
  });

  it("locks a pending reset decision and retains a single scoped actionable failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const user = userEvent.setup();
    let reject!: (cause: Error) => void;
    const resetManagedAlert = vi.fn(() => new Promise<AlertSetDetail["inventory"][number]>((_resolve, rejectRequest) => { reject = rejectRequest; }));
    render(<AlertSetsPage managementApi={alertSetsApi({ resetManagedAlert })} onEditAlert={vi.fn()} />);
    await user.click(await screen.findByRole("button", { name: "More actions for New follower" }));
    await user.click(await screen.findByRole("menuitem", { name: "Reset New follower" }));
    const dialog = screen.getByRole("dialog", { name: "Reset New follower?" });
    await user.dblClick(within(dialog).getByRole("button", { name: "Reset alert" }));
    expect(resetManagedAlert).toHaveBeenCalledOnce();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(dialog).toBeVisible();
    reject(Object.assign(new Error("Disposable persistence unavailable"), { referenceId: "fixture-reset-ref", nextStep: "Restart the disposable service before retrying." }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("fixture-reset-ref");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Restart the disposable service before retrying.");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "More actions for New follower" }));
    await user.click(await screen.findByRole("menuitem", { name: "Reset New follower" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps alert creation open with an actionable error when the command fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const createAlert = vi.fn(async () => Promise.reject(new Error("Local persistence failed")));
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({ createAlert })} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add alert" }));
    const dialog = screen.getByRole("dialog", { name: "Add alert" });
    await user.selectOptions(within(dialog).getByLabelText("Event type"), "raid");
    await user.clear(within(dialog).getByLabelText("Alert name"));
    await user.type(within(dialog).getByLabelText("Alert name"), "Retry raid");
    await user.click(within(dialog).getByRole("button", { name: "Create alert" }));

    const failure = await within(dialog).findByRole("alert");
    expect(failure).toHaveTextContent("The alert was not created");
    expect(failure).toHaveTextContent("Local persistence failed");
    expect(failure).toHaveTextContent("Review the event type and alert name, then try again.");
    expect(within(dialog).getByLabelText("Event type")).toHaveValue("raid");
    expect(within(dialog).getByLabelText("Alert name")).toHaveValue("Retry raid");
    expect(dialog).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(createAlert).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Add alert" }));
    expect(within(screen.getByRole("dialog", { name: "Add alert" })).queryByRole("radio", { name: "Clean Signal" })).not.toBeInTheDocument();
  });

  it("shows activation impact and requires explicit warning confirmation", async () => {
    const seasonal = { ...overview(), id: "set-seasonal", name: "Seasonal", active: false, starter: false };
    const warning = issue("asset-warning", "warning", "ASSET_NEEDS_REVIEW", "One alert uses an asset that needs review.");
    const api = alertSetsApi({
      listAlertSets: vi.fn(async () => [overview(), seasonal]),
      getAlertSet: vi.fn(async (setId) => ({
        ...detail(),
        overview: setId === seasonal.id ? { ...seasonal, validationIssues: [warning] } : overview()
      })),
      getAlertSetActivationImpact: vi.fn(async () => ({
        ...impact(),
        currentActiveSetId: "set-default",
        replacingActiveSetName: "Default",
        warnings: [warning]
      }))
    });
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={api} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Expand Seasonal" }));
    await user.click(screen.getByRole("button", { name: "Make Seasonal active" }));
    const dialog = await screen.findByRole("dialog", { name: "Activate Seasonal?" });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText("One alert uses an asset that needs review.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Activate with warnings" }));

    expect(api.activateAlertSet).toHaveBeenCalledWith("set-seasonal", true);
  });

  it("keeps the set review rollup stable when disabled profiles remain unreviewed", async () => {
    const seasonal: AlertSetOverview = {
      ...overview(),
      id: "set-seasonal",
      name: "Seasonal",
      active: false,
      starter: false,
      starterReviewState: "complete",
      enabledAlertCount: 1,
      profileUsage: [
        { id: "landscape", enabledAlertCount: 1, playableAlertCount: 1, blockerCount: 0, warningCount: 0 },
        { id: "vertical", enabledAlertCount: 0, playableAlertCount: 0, blockerCount: 0, warningCount: 0 }
      ],
      validationIssues: []
    };
    const seasonalDetail: AlertSetDetail = {
      ...detail(),
      overview: seasonal,
      inventory: [{
        ...alert("alert-seasonal", "Seasonal follower", "follow"),
        setId: seasonal.id,
        enabled: true,
        reviewState: "needs-review",
        targetProfileIds: ["landscape"]
      }]
    };
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={alertSetsApi({
      listAlertSets: vi.fn(async () => [overview(), seasonal]),
      getAlertSet: vi.fn(async (setId) => setId === seasonal.id ? seasonalDetail : detail())
    })} onEditAlert={vi.fn()} />);

    const seasonalSet = await screen.findByRole("region", { name: "Seasonal alert set" });
    expect(within(seasonalSet).getByText("Ready")).toBeInTheDocument();

    await user.click(within(seasonalSet).getByRole("button", { name: "Expand Seasonal" }));

    expect(within(seasonalSet).getByText("Ready")).toBeInTheDocument();
    expect(within(seasonalSet).queryByText(/alert needs review/u)).not.toBeInTheDocument();
  });

  it("opens the alert set named by route context", async () => {
    const seasonal = { ...overview(), id: "set-seasonal", name: "Seasonal", active: false, starter: false };
    const getAlertSet = vi.fn(async (setId: string) => ({
      ...detail(),
      overview: setId === seasonal.id ? seasonal : overview()
    }));

    render(
      <AlertSetsPage
        initialSetId={seasonal.id}
        managementApi={alertSetsApi({ listAlertSets: vi.fn(async () => [overview(), seasonal]), getAlertSet })}
        onEditAlert={vi.fn()}
      />
    );

    const selectedSet = await screen.findByRole("region", { name: "Seasonal alert set" });
    expect(within(selectedSet).getByRole("button", { name: "Collapse Seasonal" })).toHaveAttribute("aria-expanded", "true");
    expect(getAlertSet).toHaveBeenCalledWith(seasonal.id);
  });

  it("ignores an older route load that resolves after the current set", async () => {
    const first = { ...overview(), id: "set-first", name: "First", active: false, starter: false };
    const second = { ...overview(), id: "set-second", name: "Second", active: false, starter: false };
    const firstDetail = deferred<AlertSetDetail>();
    const getAlertSet = vi.fn((setId: string) => setId === first.id
      ? firstDetail.promise
      : Promise.resolve({ ...detail(), overview: second }));
    const api = alertSetsApi({ listAlertSets: vi.fn(async () => [first, second]), getAlertSet });

    const { rerender } = render(<AlertSetsPage initialSetId={first.id} managementApi={api} onEditAlert={vi.fn()} />);
    await waitFor(() => expect(getAlertSet).toHaveBeenCalledWith(first.id));

    rerender(<AlertSetsPage initialSetId={second.id} managementApi={api} onEditAlert={vi.fn()} />);
    const secondRegion = await screen.findByRole("region", { name: "Second alert set" });
    expect(within(secondRegion).getByRole("button", { name: "Collapse Second" })).toBeInTheDocument();

    await act(async () => firstDetail.resolve({ ...detail(), overview: first }));

    expect(within(screen.getByRole("region", { name: "Second alert set" })).getByRole("button", { name: "Collapse Second" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "First alert set" })).getByRole("button", { name: "Expand First" })).toBeInTheDocument();
  });

  it("requires typed confirmation before regenerating a connected browser source", async () => {
    const api = alertSetsApi();
    const user = userEvent.setup();
    render(<AlertSetsPage managementApi={api} onEditAlert={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Expand browser sources" }));
    await user.click(await screen.findByRole("button", { name: "Regenerate Landscape URL" }));
    const dialog = screen.getByRole("dialog", { name: "Regenerate Landscape URL?" });
    const confirmButton = screen.getByRole("button", { name: "Regenerate URL" });
    expect(dialog).toBeInTheDocument();
    expect(confirmButton).toBeDisabled();

    await user.type(screen.getByLabelText("Type REGENERATE to confirm"), "REGENERATE");
    await user.click(confirmButton);

    await waitFor(() => expect(api.regenerateOverlayOutputKey).toHaveBeenCalledWith({
      overlayId: "default",
      scope: "module",
      moduleId: "alerts",
      purpose: "live",
      targetProfileId: "landscape"
    }));
  });

  it("refreshes browser-source listener telemetry every five seconds", async () => {
    vi.useFakeTimers();
    const refreshed = detail();
    refreshed.browserSources = refreshed.browserSources.map((source) => source.targetProfileId === "landscape"
      ? { ...source, connectionState: "disconnected" as const, lastConnectedAt: "2026-07-17T12:00:00.000Z" }
      : source);
    const getAlertSet = vi
      .fn<AlertSetsApi["getAlertSet"]>()
      .mockResolvedValueOnce(detail())
      .mockResolvedValue(refreshed);

    render(<AlertSetsPage managementApi={alertSetsApi({ getAlertSet })} onEditAlert={vi.fn()} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    act(() => screen.getByRole("button", { name: "Expand browser sources" }).click());
    expect(screen.getByText("Listening now")).toBeInTheDocument();

    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });

    expect(getAlertSet).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/Not listening\. Last seen/u)).toBeInTheDocument();
    expect(screen.getByText(/Connection status updated/u)).toBeInTheDocument();
  });

  it("retains listener telemetry and marks it stale when refresh fails", async () => {
    vi.useFakeTimers();
    const reportError = vi.spyOn(console, "error").mockImplementation(() => {});
    const getAlertSet = vi
      .fn<AlertSetsApi["getAlertSet"]>()
      .mockResolvedValueOnce(detail())
      .mockRejectedValue(new Error("Local service request failed"));

    render(<AlertSetsPage managementApi={alertSetsApi({ getAlertSet })} onEditAlert={vi.fn()} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    act(() => screen.getByRole("button", { name: "Expand browser sources" }).click());
    expect(screen.getByText("Listening now")).toBeInTheDocument();

    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });

    expect(screen.getByText("Listening now")).toBeInTheDocument();
    expect(screen.getByText(/Connection status stale/u)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Unable to refresh browser-source status");
    expect(screen.getByRole("alert")).toHaveTextContent("Live status will retry automatically");

    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });

    expect(getAlertSet).toHaveBeenCalledTimes(3);
    expect(reportError).toHaveBeenCalledTimes(1);
  });
});

type AlertSetsApi = Pick<
  ManagementApi,
  | "listAlertSets"
  | "getAlertSet"
  | "getTwitchCustomRewards"
  | "createAlertSet"
  | "createAlert"
  | "createAlertVariation"
  | "duplicateManagedAlert"
  | "resetManagedAlert"
  | "deleteManagedAlert"
  | "renameAlertSet"
  | "duplicateAlertSet"
  | "getAlertSetActivationImpact"
  | "activateAlertSet"
  | "markStarterAlertSetReviewComplete"
  | "setManagedAlertEnabled"
  | "deleteAlertSet"
  | "getAlertEditorDocument"
  | "sendSavedAlertTest"
  | "sendAlertEditorTest"
  | "createOverlayOutputKey"
  | "regenerateOverlayOutputKey"
> & {
  getOverlayModuleEnabled(moduleId: "alerts" | "timers"): Promise<boolean>;
  setOverlayModuleEnabled(moduleId: "alerts" | "timers", enabled: boolean): Promise<boolean>;
};

function alertSetsApi(overrides: Partial<AlertSetsApi> = {}): AlertSetsApi {
  const source = detail();
  return {
    listAlertSets: vi.fn(async () => [source.overview]),
    getAlertSet: vi.fn(async () => source),
    getTwitchCustomRewards: vi.fn(async () => ({ rewards: [] })),
    createAlertSet: vi.fn(async ({ name }) => ({ ...source.overview, id: "set-new", name, active: false, starter: false })),
    createAlert: vi.fn(async (_setId, input) => ({ ...source.inventory[0]!, id: "alert-new", ...input })),
    createAlertVariation: vi.fn(async (alertId, input) => ({ ...source.inventory[0]!, id: "variant-new", parentAlertId: alertId, kind: "variation" as const, name: input.name })),
    duplicateManagedAlert: vi.fn(async () => ({ ...source.inventory[0]!, id: "alert-copy", name: "New follower copy" })),
    resetManagedAlert: vi.fn(async () => source.inventory[0]!),
    deleteManagedAlert: vi.fn(async () => undefined),
    renameAlertSet: vi.fn(async (_setId, { name }) => ({ ...source.overview, name })),
    duplicateAlertSet: vi.fn(async (_setId, { name }) => ({ ...source.overview, id: "set-copy", name, active: false, starter: false })),
    getAlertSetActivationImpact: vi.fn(async () => impact()),
    activateAlertSet: vi.fn(async () => ({ activeSet: source.overview, replacedSetId: null, impact: impact() })),
    markStarterAlertSetReviewComplete: vi.fn(async () => ({ ...source.overview, starterReviewState: "complete" as const })),
    setManagedAlertEnabled: vi.fn(async () => ({
      ...source,
      overview: { ...source.overview, enabledAlertCount: 1 },
      inventory: source.inventory.map((alert) => alert.id === "alert-follow" ? { ...alert, enabled: true } : alert)
    })),
    deleteAlertSet: vi.fn(async () => undefined),
    getAlertEditorDocument: vi.fn(async () => editorDocument()),
    sendAlertEditorTest: vi.fn(),
    sendSavedAlertTest: vi.fn(async (_alertId, request) => ({ status: "queued" as const, targetProfileId: request.targetProfileId, referenceId: "ref-inline-test", test: true as const, deliveredDestinations: [], unavailableDestinations: [] })),
    createOverlayOutputKey: vi.fn(async () => ({
      keyId: "key-created",
      url: "http://127.0.0.1:39187/overlay/modules/alerts/live/ovl_created?profile=landscape",
      output: output("landscape", "live")
    })),
    regenerateOverlayOutputKey: vi.fn(async () => ({
      keyId: "key-regenerated",
      url: "http://127.0.0.1:39187/overlay/modules/alerts/live/ovl_regenerated?profile=landscape",
      output: output("landscape", "live")
    })),
    getOverlayModuleEnabled: vi.fn(async () => true),
    setOverlayModuleEnabled: vi.fn(async (_moduleId, enabled) => enabled),
    ...overrides
  };
}

function detail(): AlertSetDetail {
  return {
    overview: overview(),
    inventory: [
      alert("alert-follow", "New follower", "follow"),
      alert("alert-raid", "New raid", "raid"),
      alert("alert-sub", "New subscriber", "subscription"),
      alert("alert-reward", "Custom reward", "channel_point_redemption")
    ],
    browserSources: [
      {
        id: "module:alerts:landscape:live",
        canvas: sceneOutputCanvas(), targetProfileId: "landscape",
        purpose: "live",
        connectionState: "connected",
        lastConnectedAt: "2026-07-15T05:00:00.000Z",
        keyId: "key-landscape",
        url: "http://127.0.0.1:39187/overlay/modules/alerts/live/ovl_landscape?profile=landscape",
        copyableUrlStatus: "available"
      },
      {
        id: "module:alerts:vertical:live",
        canvas: sceneOutputCanvas(0, 1080, 1920), targetProfileId: "vertical",
        purpose: "live",
        connectionState: "never-connected",
        lastConnectedAt: null,
        keyId: null,
        url: null,
        copyableUrlStatus: "create-required"
      }
    ]
  };
}

function overview(): AlertSetOverview {
  return {
    id: "set-default",
    name: "Default",
    active: true,
    starter: true,
    starterReviewState: "pending",
    enabledAlertCount: 0,
    profileUsage: [
      { id: "landscape", enabledAlertCount: 0, playableAlertCount: 0, blockerCount: 0, warningCount: 0 },
      { id: "vertical", enabledAlertCount: 0, playableAlertCount: 0, blockerCount: 0, warningCount: 0 }
    ],
    validationIssues: [issue("no-alerts", "blocker", "NO_ENABLED_ALERTS", "Enable at least one alert before activation.")],
    outputs: []
  };
}

function alert(id: string, name: string, eventType: StreamEventType) {
  return {
    id,
    setId: "set-default",
    providerKind: "twitch" as const,
    eventType,
    parentAlertId: null,
    name,
    kind: "default" as const,
    enabled: false,
    conditions: [],
    weight: 1,
    priority: null,
    reviewState: "needs-review" as const,
    targetProfileIds: ["landscape" as const],
    previewText: `${name} preview`
  };
}

function twitchRewards(): TwitchCustomReward[] {
  return [
    twitchReward("reward-hydrate", "Hydrate", 500),
    twitchReward("reward-stretch", "Stretch", 750),
    twitchReward("reward-posture", "Posture check", 1_000)
  ];
}

function twitchReward(id: string, title: string, cost: number): TwitchCustomReward {
  return {
    id,
    title,
    prompt: "",
    cost,
    backgroundColor: "#00E5CB",
    isUserInputRequired: false,
    isEnabled: true,
    isPaused: false,
    isInStock: true
  };
}

function issue(id: string, severity: "blocker" | "warning", code: string, message: string) {
  return {
    id,
    severity,
    code,
    message,
    nextStep: "Review the affected alert.",
    targetProfileId: null,
    providerKind: null,
    eventType: null,
    alertId: null,
    referenceId: null
  } as const;
}

function impact(): AlertSetActivationImpact {
  return {
    currentActiveSetId: "set-default",
    replacingActiveSetName: null,
    enabledAlertCount: 0,
    affectedTargetProfileIds: ["landscape"],
    affectedEventTypes: [],
    blockers: [],
    warnings: []
  };
}

function output(targetProfileId: "landscape" | "vertical", purpose: "live") {
  return { canvas: sceneOutputCanvas(0, targetProfileId === "vertical" ? 1080 : 1920, targetProfileId === "vertical" ? 1920 : 1080),
    id: `module:alerts:${targetProfileId}:${purpose}`,
    label: `Alerts ${targetProfileId} ${purpose}`,
    purpose,
    scope: "module" as const,
    moduleId: "alerts",
    targetProfileId,
    overlayId: "default",
    enabled: true,
    keyId: "key-regenerated",
    url: `http://127.0.0.1:39187/overlay/modules/alerts/${purpose}/ovl_regenerated?profile=${targetProfileId}`,
    copyableUrlStatus: "available" as const
  };
}

function editorDocument(): AlertEditorDocument {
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
    layers: [{
      id: "layer-message",
      name: "Message",
      type: "text",
      visible: true,
      order: 0,
      template: "Thanks, {userName}!",
      textStyle: structuredClone(compatibilityAlertTextStyle),
      boxStyle: structuredClone(compatibilityAlertTextBoxStyle),
      animation: { mode: "preset", entrance: "fade", exit: "fade", durationMs: 300, delayMs: 0, easing: "ease-out" }
    }],
    targetProfiles: [
      { id: "landscape", enabled: true, reviewState: "ready", layerLayouts: [{ layerId: "layer-message", x: 100, y: 100, width: 600, height: 180, zIndex: 0 }] },
      { id: "vertical", enabled: true, reviewState: "ready", layerLayouts: [{ layerId: "layer-message", x: 100, y: 100, width: 600, height: 180, zIndex: 0 }] }
    ],
    samplePayloads: [{ id: "normal", label: "Normal", kind: "built-in", payload: { userName: "James" } }]
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}
