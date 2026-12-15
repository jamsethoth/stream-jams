import { renderManagement as render } from "../../test-support/render-management.js";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  configurationBackupLimits,
  type ConfigurationBackupArchive,
  type ConfigurationRestorePreflight
} from "@stream-jams/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AudioApi } from "../audio/audio-api.js";
import type { ManagementApi } from "../management-api.js";
import { ManagementHttpError } from "../management-http-client.js";
import { DirtyNavigationProvider, useManagementNavigation } from "../navigation/dirty-navigation.js";
import { SettingsPanel as ProductionSettingsPanel, type SettingsPanelProps } from "./SettingsPanel.js";
import type { SurfaceSettingsApi } from "./overlay-surfaces-api.js";

const emptySurfaceApi: SurfaceSettingsApi = {
  load: async () => ({ surfaces: [], desktop: { available: false, displays: [], state: "unavailable", message: null }, desktopBindingState: "not-needed" }),
  save: vi.fn(), retry: vi.fn()
};
function SettingsPanel(props: SettingsPanelProps) {
  return <ProductionSettingsPanel {...props} surfaceApi={props.surfaceApi ?? emptySurfaceApi} />;
}

describe("SettingsPanel", () => {
  afterEach(() => { cleanup(); window.history.replaceState(null, "", "/manage/settings"); });

  it("loads automation only when expanded and opens approval hash links", async () => {
    const automationApi = { listPairings: vi.fn(async () => []), listGrants: vi.fn(async () => []), approve: vi.fn(), deny: vi.fn(), revoke: vi.fn() };
    const view = render(<SettingsPanel audioApi={createAudioApi()} managementApi={createManagementApi()} automationApi={automationApi} />);
    await screen.findByText("Automation"); expect(automationApi.listPairings).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText("Automation"));
    expect(await screen.findByText("No paired clients.")).toBeInTheDocument();
    view.unmount(); window.history.replaceState(null, "", "/manage/settings#automation");
    render(<SettingsPanel audioApi={createAudioApi()} managementApi={createManagementApi()} automationApi={automationApi} />);
    expect((await screen.findByText("Automation")).closest("details")).toHaveAttribute("open");
    expect(await screen.findByText("No paired clients.")).toBeInTheDocument();
  });

  it("shows Event replay only when the API supports it and loads it when expanded", async () => {
    const getEventBusSettings = vi.fn(async () => ({ replayAgeSeconds: 120 }));
    const saveEventBusSettings = vi.fn(async (settings: { replayAgeSeconds: number }) => settings);
    const view = render(<SettingsPanel audioApi={createAudioApi()} managementApi={createManagementApi()} />);
    await screen.findByText("Automation");
    expect(screen.queryByText("Event replay")).not.toBeInTheDocument();
    view.unmount();

    render(<SettingsPanel audioApi={createAudioApi()} managementApi={createManagementApi({ getEventBusSettings, saveEventBusSettings })} />);
    await userEvent.click(await screen.findByText("Event replay"));
    expect(await screen.findByRole("combobox", { name: "Replay age" })).toHaveValue("120");
    expect(getEventBusSettings).toHaveBeenCalledTimes(1);
  });

  it("collapses advanced settings and preserves server edits across disclosure toggles", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel audioApi={createAudioApi()} managementApi={createManagementApi()} />);

    const serverSummary = await screen.findByText("Server settings");
    const serverDetails = serverSummary.closest("details");
    expect(serverDetails).not.toHaveAttribute("open");
    expect((await screen.findByText(/Audio outputs · 1 configured/)).closest("details")).not.toHaveAttribute("open");
    expect((await screen.findByText(/Overlay surfaces · 0 configured/)).closest("details")).not.toHaveAttribute("open");
    expect(screen.getByText("Data and backup").closest("details")).not.toHaveAttribute("open");

    await user.click(serverSummary.closest("summary")!);
    expect(serverDetails).toHaveAttribute("open");
    const port = screen.getByLabelText("Port");
    await user.clear(port);
    await user.type(port, "40123");
    await user.click(serverSummary);
    await user.click(serverSummary);
    expect(screen.getByLabelText("Port")).toHaveValue(40123);
  });

  it("shows Save server settings only after an edit and returns focus to the port after saving", async () => {
    const user = userEvent.setup();
    const managementApi = createManagementApi();
    render(<SettingsPanel audioApi={createAudioApi()} managementApi={managementApi} />);
    await user.click((await screen.findByText("Server settings")).closest("summary")!);
    expect(screen.queryByRole("button", { name: "Save server settings" })).not.toBeInTheDocument();
    const port = screen.getByLabelText("Port");
    await user.clear(port);
    await user.type(port, "40123");
    const save = screen.getByRole("button", { name: "Save server settings" });
    save.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save server settings" })).not.toBeInTheDocument());
    expect(managementApi.updateServerConfig).toHaveBeenCalledWith({ host: "127.0.0.1", port: 40123 });
    expect(screen.getByLabelText("Port")).toHaveFocus();
  });

  it("gives the embedded Audio outputs and Overlay surfaces sections their heading in the summary", async () => {
    render(<SettingsPanel audioApi={createAudioApi()} managementApi={createManagementApi()} />);
    expect(await screen.findByRole("heading", { name: /^Audio outputs · / })).toBeVisible();
    expect(screen.getByRole("heading", { name: /^Overlay surfaces · / })).toBeVisible();
  });

  it("opens backup restore from its hash and gates confirmation controls on valid preflight", async () => {
    window.history.replaceState(null, "", "/manage/settings#backup-restore");
    render(<SettingsPanel managementApi={createManagementApi()} />);

    const backupDetails = (await screen.findByText("Data and backup")).closest("details");
    expect(backupDetails).toHaveAttribute("open");
    expect(screen.queryByLabelText("Type RESTORE to confirm")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Regenerate overlay route keys/ })).not.toBeInTheDocument();

    await userEvent.upload(screen.getByLabelText("Backup file"), backupFile());
    expect(await screen.findByLabelText("Type RESTORE to confirm")).toBeVisible();
    expect(screen.getByRole("checkbox", { name: /Regenerate overlay route keys/ })).toBeVisible();
  });

  it("saves both server and surface drafts through the shared navigation guard", async () => {
    const user = userEvent.setup();
    const managementApi = createManagementApi();
    const value: import("@stream-jams/core").SurfaceSettingsView = { surfaces: [{ id: "desktop:primary", kind: "desktop" as const, enabled: false, displayId: null, displayLabel: null, autoFollowDisplayName: false, opacity: 1, layers: [{ moduleId: "alerts", visible: true }] }], desktop: { available: true, displays: [], state: "disabled" as const, message: null }, desktopBindingState: "not-needed" as const };
    const surfaceApi: SurfaceSettingsApi = { load: async () => value, save: vi.fn(async surface => ({ ...value, surfaces: [{ ...surface, displayLabel: null }] })), retry: vi.fn() };
    window.history.replaceState(null, "", "/manage/settings");
    render(<DirtyNavigationProvider><SettingsNavigationHarness audioApi={createAudioApi()} managementApi={managementApi} surfaceApi={surfaceApi} /></DirtyNavigationProvider>);
    await user.click(await screen.findByRole("checkbox", { name: "Show Alerts on Desktop overlay" }));
    const port = screen.getByLabelText("Port");
    await user.clear(port); await user.type(port, "40123");
    await user.click(screen.getByRole("button", { name: "Go home" }));
    await user.click(await screen.findByRole("button", { name: "Save and leave" }));
    await waitFor(() => expect(window.location.pathname).toBe("/manage"));
    expect(managementApi.updateServerConfig).toHaveBeenCalledWith({ host: "127.0.0.1", port: 40123 });
    expect(surfaceApi.save).toHaveBeenCalledWith(expect.objectContaining({ layers: [{ moduleId: "alerts", visible: false }] }));
  });

  it("saves the desktop opt-out explicitly and does not show it in CLI mode", async () => {
    const managementApi = createManagementApi({ getDesktopConfig: async () => ({ available: true, closeToTray: true, gpuAcceleration: true }) });
    const view = render(<SettingsPanel managementApi={managementApi} />);
    await userEvent.click(await screen.findByRole("checkbox", { name: "Close window to tray" }));
    expect(managementApi.updateDesktopConfig).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Save desktop settings" }));
    expect(await screen.findByText("Desktop settings saved.")).toBeVisible();
    expect(managementApi.updateDesktopConfig).toHaveBeenCalledWith({ closeToTray: false, gpuAcceleration: true });
    expect(screen.getByRole("checkbox", { name: "Close window to tray" })).not.toBeChecked();
    expect(screen.queryByText("Restart Stream Jams to apply the GPU acceleration change.")).not.toBeInTheDocument();
    view.unmount();
    render(<SettingsPanel managementApi={createManagementApi()} />);
    await screen.findByLabelText("Port");
    expect(screen.queryByRole("checkbox", { name: "Close window to tray" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Use GPU acceleration" })).not.toBeInTheDocument();
  });

  it("saves the GPU opt-out, notes that it applies after a restart, and clears the note when restored", async () => {
    const user = userEvent.setup();
    const managementApi = createManagementApi({ getDesktopConfig: vi.fn(async () => ({ available: true, closeToTray: false, gpuAcceleration: true })) });
    render(<SettingsPanel managementApi={managementApi} />);
    const gpu = await screen.findByRole("checkbox", { name: "Use GPU acceleration" });
    expect(gpu).toBeChecked();
    expect(screen.getByText(/Takes effect the next time Stream Jams starts\./)).toBeVisible();
    await user.click(gpu);
    expect(screen.queryByText("Restart Stream Jams to apply the GPU acceleration change.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save desktop settings" }));
    expect(await screen.findByText("Desktop settings saved.")).toBeVisible();
    expect(managementApi.updateDesktopConfig).toHaveBeenLastCalledWith({ closeToTray: false, gpuAcceleration: false });
    expect(screen.getByRole("checkbox", { name: "Use GPU acceleration" })).not.toBeChecked();
    expect(screen.getByText("Restart Stream Jams to apply the GPU acceleration change.")).toBeVisible();
    await user.click(screen.getByRole("checkbox", { name: "Use GPU acceleration" }));
    await user.click(screen.getByRole("button", { name: "Save desktop settings" }));
    await waitFor(() => expect(managementApi.updateDesktopConfig).toHaveBeenLastCalledWith({ closeToTray: false, gpuAcceleration: true }));
    await waitFor(() => expect(screen.queryByText("Restart Stream Jams to apply the GPU acceleration change.")).not.toBeInTheDocument());
  });

  it("guards an unsaved GPU change on navigation, saving or discarding it", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/manage/settings");
    const managementApi = createManagementApi({ getDesktopConfig: vi.fn(async () => ({ available: true, closeToTray: true, gpuAcceleration: false })) });
    const view = render(<DirtyNavigationProvider><SettingsNavigationHarness audioApi={createAudioApi()} managementApi={managementApi} /></DirtyNavigationProvider>);
    await user.click(await screen.findByRole("checkbox", { name: "Use GPU acceleration" }));
    await user.click(screen.getByRole("button", { name: "Go home" }));
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(window.location.pathname).toBe("/manage"));
    expect(managementApi.updateDesktopConfig).not.toHaveBeenCalled();
    view.unmount();

    window.history.replaceState(null, "", "/manage/settings");
    render(<DirtyNavigationProvider><SettingsNavigationHarness audioApi={createAudioApi()} managementApi={managementApi} /></DirtyNavigationProvider>);
    await user.click(await screen.findByRole("checkbox", { name: "Use GPU acceleration" }));
    await user.click(screen.getByRole("button", { name: "Go home" }));
    await user.click(await screen.findByRole("button", { name: "Save and leave" }));
    await waitFor(() => expect(window.location.pathname).toBe("/manage"));
    expect(managementApi.updateDesktopConfig).toHaveBeenCalledWith({ closeToTray: true, gpuAcceleration: true });
  });

  it("keeps the desktop draft recoverable when saving fails", async () => {
    render(<SettingsPanel managementApi={createManagementApi({
      getDesktopConfig: async () => ({ available: true, closeToTray: true, gpuAcceleration: true }),
      updateDesktopConfig: async () => { throw new Error("Disk is read-only"); }
    })} />);
    await userEvent.click(await screen.findByRole("checkbox", { name: "Close window to tray" }));
    await userEvent.click(screen.getByRole("button", { name: "Save desktop settings" }));
    expect(await screen.findByText("Disk is read-only")).toBeVisible();
    expect(screen.getByRole("button", { name: "Save desktop settings" })).toBeEnabled();
  });

  it("shows global preferences, storage, logging, and compatibility information", async () => {
    const user = userEvent.setup();
    const managementApi = createManagementApi();

    render(<SettingsPanel managementApi={managementApi} />);

    const panel = await screen.findByRole("region", { name: "Settings" });
    await openDisclosure(user, "Data and backup");
    expect(await within(panel).findByText("C:/Users/James/.stream-jams/data")).toBeVisible();
    expect(within(panel).getByText(/Schema 9/)).toBeVisible();
    expect(within(panel).getByRole("group", { name: "Theme" })).toBeVisible();
    expect(within(panel).queryByText("Moderation")).not.toBeInTheDocument();

    const port = within(panel).getByLabelText("Port");
    await user.clear(port);
    await user.type(port, "40123");
    await user.click(within(panel).getByRole("button", { name: "Save server settings" }));
    expect(managementApi.updateServerConfig).toHaveBeenCalledWith({ host: "127.0.0.1", port: 40123 });
  });

  it("shows only retry when the initial settings load fails", async () => {
    const user = userEvent.setup();
    const getServerConfig = vi.fn()
      .mockRejectedValueOnce(new Error("Local service unavailable"))
      .mockResolvedValue({ host: "127.0.0.1", port: 39187 });
    const managementApi = createManagementApi({ getServerConfig });

    render(<SettingsPanel managementApi={managementApi} />);
    expect(await screen.findByText("Settings could not be loaded")).toBeVisible();
    expect(screen.getByRole("button", { name: "Retry loading settings" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save server settings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export backup" })).not.toBeInTheDocument();
    expect(screen.queryByText("No backup selected.")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry loading settings" }));
    // Save appears once there is an unsaved change, so the reloaded form is checked through its field.
    expect(await screen.findByLabelText("Port")).toHaveValue(39187);
    expect(getServerConfig).toHaveBeenCalledTimes(2);
  });

  it("opens the data folder and clears retained logs with visible completion", async () => {
    const user = userEvent.setup();
    const managementApi = createManagementApi();

    render(<SettingsPanel managementApi={managementApi} />);
    await openDisclosure(user, "Data and backup");

    await user.click(await screen.findByRole("button", { name: "Open data folder" }));
    expect(managementApi.openDataFolder).toHaveBeenCalledOnce();
    expect(await screen.findByRole("status")).toHaveClass("management-toast--success");
    expect(screen.getByRole("status")).toHaveTextContent("Data folder opened");

    await user.click(screen.getByRole("button", { name: "Clear old logs now" }));
    expect(managementApi.clearOldLogs).toHaveBeenCalledOnce();
    expect(await screen.findByRole("status")).toHaveTextContent("3 old log files cleared");
  });

  it("disables maintenance actions and explains work while cleanup is busy", async () => {
    const user = userEvent.setup();
    let finishCleanup: ((result: { readonly deletedCount: number }) => void) | undefined;
    const managementApi = createManagementApi({
      clearOldLogs: vi.fn(() => new Promise<{ readonly deletedCount: number }>((resolve) => {
        finishCleanup = resolve;
      }))
    });

    render(<SettingsPanel managementApi={managementApi} />);
    await openDisclosure(user, "Data and backup");
    await user.click(await screen.findByRole("button", { name: "Clear old logs now" }));

    expect(screen.getByRole("button", { name: "Clearing old logs..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Open data folder" })).toBeDisabled();
    finishCleanup?.({ deletedCount: 0 });
    expect(await screen.findByText("No expired log files needed clearing.")).toBeVisible();
  });

  it("shows a human-readable maintenance failure with next step and reference ID", async () => {
    const user = userEvent.setup();
    const managementApi = createManagementApi({
      openDataFolder: vi.fn(async () => {
        throw new ManagementHttpError("A server error occurred. Use the error ID to find details in backend logs. (INTERNAL_SERVER_ERROR, err_open_folder)", "INTERNAL_SERVER_ERROR", "err_open_folder");
      })
    });

    render(<SettingsPanel managementApi={managementApi} />);
    await user.click(await screen.findByRole("button", { name: "Open data folder" }));

    expect(await screen.findByText("Data folder was not opened")).toBeVisible();
    expect(screen.getByText("Open the configured data folder manually, then check Diagnostics and retry.")).toBeVisible();
    expect(screen.getByText("err_open_folder")).toBeVisible();
  });

  it("restores the backup and restore hash target after async settings load", async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView
    });
    window.history.replaceState(null, "", "/manage/settings#backup-restore");

    render(<SettingsPanel managementApi={createManagementApi()} />);

    expect(await screen.findByRole("heading", { name: "Backup and restore" })).toBeVisible();
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" }));
  });

  it("integrates named audio outputs and restores the audio deep-link target", async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView
    });
    window.history.replaceState(null, "", "/manage/settings#audio-outputs");

    render(<SettingsPanel audioApi={createAudioApi()} managementApi={createManagementApi()} />);

    expect(await screen.findByText("Headphones")).toBeVisible();
    // The Settings disclosure summary carries the title; the embedded panel no longer repeats it.
    expect(screen.getByRole("region", { name: "Audio outputs" })).toBeVisible();
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" }));
  });

  it("guards route drafts on navigation and saves them before leaving", async () => {
    const user = userEvent.setup();
    const audioApi = createAudioApi();
    window.history.replaceState(null, "", "/manage/settings");
    render(
      <DirtyNavigationProvider>
        <SettingsNavigationHarness audioApi={audioApi} managementApi={createManagementApi()} />
      </DirtyNavigationProvider>
    );
    await openDisclosure(user, /^Audio outputs ·/);

    const name = await screen.findByLabelText("Output name");
    await user.clear(name);
    await user.type(name, "Private headphones");
    await user.click(screen.getByRole("button", { name: "Go home" }));
    expect(await screen.findByRole("dialog", { name: "Leave with unsaved changes?" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Save and leave" }));
    await waitFor(() => expect(audioApi.updateRoute).toHaveBeenCalledWith("route-a", {
      name: "Private headphones", confirmLiveImpact: false
    }));
    await waitFor(() => expect(window.location.pathname).toBe("/manage"));
  });

  it("guards and discards an unfinished new output on navigation", async () => {
    const user = userEvent.setup();
    const audioApi = createAudioApi();
    window.history.replaceState(null, "", "/manage/settings");
    render(<DirtyNavigationProvider><SettingsNavigationHarness audioApi={audioApi} managementApi={createManagementApi()} /></DirtyNavigationProvider>);
    await openDisclosure(user, /^Audio outputs ·/);

    await user.type(await screen.findByLabelText("New output name"), "Draft speakers");
    await user.click(screen.getByRole("button", { name: "Go home" }));
    expect(await screen.findByRole("dialog", { name: "Leave with unsaved changes?" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Discard" }));

    await waitFor(() => expect(window.location.pathname).toBe("/manage"));
    expect(audioApi.createRoute).not.toHaveBeenCalled();
  });

  it("keeps an Audio save failure reference and correction inside the active navigation dialog", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/manage/settings");
    const audioApi = createAudioApi();
    audioApi.updateRoute = vi.fn(async () => { throw new ManagementHttpError("Device settings could not be written", "AUDIO_SAVE_FAILED", "ref-disposable-audio", "Reconnect the selected endpoint, then retry."); });
    render(<DirtyNavigationProvider><SettingsNavigationHarness audioApi={audioApi} managementApi={createManagementApi()} /></DirtyNavigationProvider>);
    await openDisclosure(user, /^Audio outputs ·/);
    const name = await screen.findByLabelText("Output name");
    await user.clear(name); await user.type(name, "Retained failed draft");
    await user.click(screen.getByRole("button", { name: "Go home" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Leave with unsaved changes?" }));
    await user.click(dialog.getByRole("button", { name: "Save and leave" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("ref-disposable-audio");
    expect(dialog.getByRole("alert")).toHaveTextContent("Reconnect the selected endpoint, then retry.");
    expect(dialog.getByRole("link", { name: "Review audio outputs" })).toHaveAttribute("href", "/manage/settings#audio-outputs");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(audioApi.updateRoute).toHaveBeenCalledOnce();
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(name).toHaveValue("Retained failed draft");
    expect(window.location.pathname).toBe("/manage/settings");
  });

  it("keeps navigation rebind confirmation under one announcement owner until explicit review", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/manage/settings");
    const audioApi = createAudioApi();
    const status = await audioApi.getStatus();
    audioApi.getStatus = vi.fn(async () => ({ ...status, capability: { ...status.capability, devices: [...status.capability.devices, { deviceId: "endpoint-b", label: "Stream speakers" }] } }));
    audioApi.updateRoute = vi.fn()
      .mockRejectedValueOnce(new ManagementHttpError("Changing this binding affects saved items", "AUDIO_ROUTE_CONFIRMATION_REQUIRED", "ref-disposable-rebind", "Review the affected items, then confirm the binding change.", [], [{ moduleId: "alerts", ownerId: "alert-a", ownerName: "New follower", variantId: null }]))
      .mockRejectedValueOnce(new ManagementHttpError("Changing this binding affects saved items", "AUDIO_ROUTE_CONFIRMATION_REQUIRED", "ref-disposable-rebind-retry", "Review the affected items, then confirm the binding change.", [], [{ moduleId: "alerts", ownerId: "alert-a", ownerName: "New follower", variantId: null }]))
      .mockResolvedValueOnce({ id: "route-a", name: "Retained rebind draft", deviceId: "endpoint-b", deviceLabel: "Stream speakers", autoFollowDeviceName: false });
    render(<DirtyNavigationProvider><SettingsNavigationHarness audioApi={audioApi} managementApi={createManagementApi()} /></DirtyNavigationProvider>);
    await openDisclosure(user, /^Audio outputs ·/);
    const name = await screen.findByLabelText("Output name");
    await user.clear(name); await user.type(name, "Retained rebind draft");
    const device = screen.getByLabelText("Output device");
    await user.selectOptions(device, "endpoint-b");
    await user.click(screen.getByRole("button", { name: "Go home" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Leave with unsaved changes?" }));
    await user.click(dialog.getByRole("button", { name: "Save and leave" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("ref-disposable-rebind");
    expect(dialog.getByRole("alert")).toHaveTextContent("Review the affected items, then confirm the binding change.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(audioApi.updateRoute).toHaveBeenCalledExactlyOnceWith("route-a", { name: "Retained rebind draft", deviceId: "endpoint-b", confirmLiveImpact: false });
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(name).toHaveValue("Retained rebind draft");
    expect(device).toHaveValue("endpoint-b");
    expect(screen.getByText("Confirm affected items before rebinding")).toBeVisible();
    expect(screen.getByText("Alerts: New follower")).toBeVisible();
    expect(audioApi.updateRoute).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Save output" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Confirm affected items before rebinding");
    expect(audioApi.updateRoute).toHaveBeenCalledTimes(2);
    expect(audioApi.updateRoute).toHaveBeenLastCalledWith("route-a", { name: "Retained rebind draft", deviceId: "endpoint-b", confirmLiveImpact: false });
    await user.click(screen.getByRole("button", { name: "Confirm binding change" }));
    expect(audioApi.updateRoute).toHaveBeenLastCalledWith("route-a", { name: "Retained rebind draft", deviceId: "endpoint-b", confirmLiveImpact: true });
    expect(await screen.findByText("Retained rebind draft saved.")).toBeVisible();
    expect(window.location.pathname).toBe("/manage/settings");
  });

  it("keeps an Overlay save failure reference and retained draft inside the active navigation dialog", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/manage/settings");
    const surfaceApi: SurfaceSettingsApi = {
      load: async () => ({ surfaces: [{ id: "desktop:primary", kind: "desktop", enabled: false, displayId: null, displayLabel: null, autoFollowDisplayName: false, opacity: 1, layers: [{ moduleId: "alerts", visible: true }] }], desktop: { available: true, displays: [], state: "disabled", message: null }, desktopBindingState: "not-needed" }),
      save: vi.fn(async () => { throw new ManagementHttpError("Surface settings could not be written", "SURFACE_SAVE_FAILED", "ref-disposable-surface", "Check the saved surface, then retry."); }), retry: vi.fn()
    };
    render(<DirtyNavigationProvider><SettingsNavigationHarness audioApi={createAudioApi()} surfaceApi={surfaceApi} managementApi={createManagementApi()} /></DirtyNavigationProvider>);
    await openDisclosure(user, /^Overlay surfaces ·/);
    const visible = await screen.findByRole("checkbox", { name: "Show Alerts on Desktop overlay" });
    await user.click(visible);
    await user.click(screen.getByRole("button", { name: "Go home" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Leave with unsaved changes?" }));
    await user.click(dialog.getByRole("button", { name: "Save and leave" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("ref-disposable-surface");
    expect(dialog.getByRole("link", { name: "Review overlay surfaces" })).toHaveAttribute("href", "/manage/settings#overlay-surfaces");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(surfaceApi.save).toHaveBeenCalledOnce();
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(visible).not.toBeChecked();
    expect(window.location.pathname).toBe("/manage/settings");
  });

  it("keeps an unnamed device draft and blocks Save and leave with an inline error", async () => {
    const user = userEvent.setup();
    const audioApi = createAudioApi();
    window.history.replaceState(null, "", "/manage/settings");
    render(<DirtyNavigationProvider><SettingsNavigationHarness audioApi={audioApi} managementApi={createManagementApi()} /></DirtyNavigationProvider>);
    await openDisclosure(user, /^Audio outputs ·/);

    await user.selectOptions(await screen.findByLabelText("New output device"), "endpoint-a");
    await user.click(screen.getByRole("button", { name: "Go home" }));
    await user.click(await screen.findByRole("button", { name: "Save and leave" }));

    expect(await screen.findByText("Audio output needs a name")).toBeVisible();
    expect(screen.getByLabelText("New output device")).toHaveValue("endpoint-a");
    expect(window.location.pathname).toBe("/manage/settings");
    expect(audioApi.createRoute).not.toHaveBeenCalled();
  });

  it("downloads a versioned backup and reports completion", async () => {
    const user = userEvent.setup();
    const managementApi = createManagementApi();
    const createObjectURL = vi.fn(() => "blob:backup");
    const revokeObjectURL = vi.fn();
    Object.defineProperties(URL, {
      createObjectURL: { configurable: true, value: createObjectURL },
      revokeObjectURL: { configurable: true, value: revokeObjectURL }
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(<SettingsPanel managementApi={managementApi} />);
    await openDisclosure(user, "Data and backup");
    await user.click(await screen.findByRole("button", { name: "Export backup" }));

    expect(await screen.findByRole("status")).toHaveClass("management-toast--success");
    expect(screen.getByRole("status")).toHaveTextContent("Backup exported");
    expect(managementApi.exportConfigurationBackup).toHaveBeenCalledOnce();
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    click.mockRestore();
  });

  it("shows every validation blocker and keeps restore disabled", async () => {
    const user = userEvent.setup();
    const managementApi = createManagementApi({
      preflightConfigurationRestore: vi.fn(async () => ({
        ...validPreflight(),
        state: "invalid" as const,
        blockers: [actionable("Backup asset checksum does not match", "Export the backup again.")]
      }))
    });

    render(<SettingsPanel managementApi={managementApi} />);
    await openDisclosure(user, "Data and backup");
    await user.upload(await screen.findByLabelText("Backup file"), backupFile());

    expect(await screen.findByText("Backup asset checksum does not match")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Restore configuration" })).not.toBeInTheDocument();
  });

  it("opens Data and backup and marks its summary when stored backup status needs attention", async () => {
    const blocker = actionable("Backup storage is unavailable", "Check the data folder permissions.");
    const managementApi = createManagementApi({
      getConfigurationBackupSummary: vi.fn(async () => ({
        state: "invalid" as const,
        appVersion: "0.0.0",
        schemaVersion: 9,
        configurationRecordCount: 12,
        assetCount: 3,
        totalAssetBytes: 2048,
        dataDirectory: "C:/isolated/data",
        assetDirectory: "C:/isolated/assets",
        logLevel: "INFO" as const,
        logRetentionHours: 48,
        secretExclusions: [],
        blockers: [blocker]
      }))
    });

    render(<SettingsPanel managementApi={managementApi} />);

    const summary = await screen.findByText("Data and backup · Needs attention");
    await waitFor(() => expect(summary.closest("details")).toHaveAttribute("open"));
    expect(screen.getByText("Backup storage is unavailable")).toBeVisible();
  });

  it("rejects an oversized archive before reading or sending it", async () => {
    const user = userEvent.setup();
    const managementApi = createManagementApi();
    const file = backupFile();
    Object.defineProperty(file, "size", { value: configurationBackupLimits.maxArchiveBytes + 1 });

    render(<SettingsPanel managementApi={managementApi} />);
    await openDisclosure(user, "Data and backup");
    await user.upload(await screen.findByLabelText("Backup file"), file);

    expect(await screen.findByText("Backup file is too large")).toBeVisible();
    expect(managementApi.preflightConfigurationRestore).not.toHaveBeenCalled();
  });

  it("requires typed confirmation and shows regenerated URLs plus provider reconnect steps", async () => {
    const user = userEvent.setup();
    const managementApi = createManagementApi();

    render(<SettingsPanel managementApi={managementApi} />);
    await openDisclosure(user, "Data and backup");
    await user.upload(await screen.findByLabelText("Backup file"), backupFile());

    expect(await screen.findByText("1 alert set")).toBeVisible();
    const restore = screen.getByRole("button", { name: "Restore configuration" });
    expect(restore).toBeDisabled();
    await user.type(screen.getByLabelText("Type RESTORE to confirm"), "RESTORE");
    expect(restore).toBeEnabled();
    await user.click(restore);

    expect(managementApi.restoreConfiguration).toHaveBeenCalledWith(expect.objectContaining({
      confirmation: "RESTORE",
      regenerateRouteKeys: true
    }));
    expect((await screen.findByText("Configuration restored.")).closest(".management-toast")).toHaveClass("management-toast--warning");
    expect(await screen.findByText("Update browser-source URLs")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Reveal Landscape live browser-source URL" }));
    expect(screen.getByLabelText("Landscape live browser-source URL")).toHaveTextContent("http://127.0.0.1:39187/overlay/new-key");
    expect(screen.getByText("Reconnect Twitch")).toBeVisible();
  });
});

type SettingsApi = Pick<
  ManagementApi,
  "getDesktopConfig" | "updateDesktopConfig" | "getServerConfig" | "updateServerConfig" | "getConfigurationBackupSummary" | "exportConfigurationBackup" | "preflightConfigurationRestore" | "restoreConfiguration" | "openDataFolder" | "clearOldLogs" | "getEventBusSettings" | "saveEventBusSettings"
>;

async function openDisclosure(user: ReturnType<typeof userEvent.setup>, name: string | RegExp): Promise<void> {
  const label = await screen.findByText(name);
  const details = label.closest("details");
  if (details?.open !== true) await user.click(label.closest("summary")!);
}

function createManagementApi(overrides: Partial<SettingsApi> = {}): SettingsApi {
  return {
    getDesktopConfig: vi.fn(async () => ({ available: false, closeToTray: true, gpuAcceleration: true })),
    updateDesktopConfig: vi.fn(async (input) => ({ ...input, available: true })),
    getServerConfig: vi.fn(async () => ({ host: "127.0.0.1", port: 39187 })),
    updateServerConfig: vi.fn(async (input) => input),
    getConfigurationBackupSummary: vi.fn(async () => ({
      state: "ready" as const,
      appVersion: "0.0.0",
      schemaVersion: 9,
      configurationRecordCount: 12,
      assetCount: 3,
      totalAssetBytes: 2048,
      dataDirectory: "C:/Users/James/.stream-jams/data",
      assetDirectory: "C:/Users/James/.stream-jams/assets",
      logLevel: "INFO" as const,
      logRetentionHours: 48,
      secretExclusions: ["Provider credentials and tokens", "Overlay route keys and hashes"],
      blockers: []
    })),
    exportConfigurationBackup: vi.fn(async () => backupArchive()),
    preflightConfigurationRestore: vi.fn(async () => validPreflight()),
    restoreConfiguration: vi.fn(async () => ({
      state: "completed" as const,
      safetyBackupPath: "C:/Users/James/.stream-jams/backups/pre-restore.streamjams-backup",
      restored: validPreflight().impact!,
      regeneratedOutputs: [{ label: "Landscape live", url: "http://127.0.0.1:39187/overlay/new-key" }],
      reconnectProviders: ["Twitch"],
      warnings: []
    })),
    openDataFolder: vi.fn(async () => ({ dataDirectory: "C:/Users/James/.stream-jams/data" })),
    clearOldLogs: vi.fn(async () => ({ deletedCount: 3 })),
    ...overrides
  };
}

function createAudioApi(): AudioApi {
  return {
    getStatus: vi.fn(async () => ({
      capability: { available: true, devices: [{ deviceId: "endpoint-a", label: "USB headphones" }], reason: null, nextStep: null },
      muted: false,
      routes: [{ route: { id: "route-a", name: "Headphones", deviceId: "endpoint-a", deviceLabel: "USB headphones", autoFollowDeviceName: false }, state: "ready" as const, automaticBindingState: "not-needed" as const }]
    })),
    createRoute: vi.fn(),
    updateRoute: vi.fn(async (id, input) => ({
      id,
      name: input.name ?? "Headphones",
      deviceId: input.deviceId === undefined ? "endpoint-a" : input.deviceId,
      deviceLabel: input.deviceId === null ? null : "USB headphones",
      autoFollowDeviceName: input.autoFollowDeviceName ?? false
    })),
    deleteRoute: vi.fn(async () => undefined),
    testRoute: vi.fn(async (routeId) => ({ routeId, muted: false })),
    retry: vi.fn(async () => undefined)
  };
}

function SettingsNavigationHarness({ audioApi, managementApi, surfaceApi }: { readonly audioApi: AudioApi; readonly managementApi: SettingsApi; readonly surfaceApi?: SurfaceSettingsApi }) {
  const navigation = useManagementNavigation();
  return <><button onClick={() => navigation.requestNavigation({ id: "home" })} type="button">Go home</button><SettingsPanel audioApi={audioApi} surfaceApi={surfaceApi} managementApi={managementApi} />{navigation.guard}</>;
}

function backupArchive(): ConfigurationBackupArchive {
  return {
    manifest: { format: "stream-jams-backup", archiveVersion: 2, appVersion: "0.0.0", schemaVersion: 9, createdAt: "2026-07-15T05:00:00.000Z", configurationChecksum: `sha256:${"a".repeat(64)}`, configurationRecordCount: 0, assetCount: 0, totalAssetBytes: 0 },
    configuration: { appConfig: {}, tables: {}, providerReconnectMetadata: [], overlayOutputs: [] },
    assets: []
  };
}

function validPreflight(): ConfigurationRestorePreflight {
  return {
    state: "valid",
    archiveId: `sha256:${"b".repeat(64)}`,
    appVersion: "0.0.0",
    schemaVersion: 9,
    createdAt: "2026-07-15T05:00:00.000Z",
    impact: { configurationRecords: 12, providers: 1, alertSets: 1, assets: 3, preferences: 1, browserOutputs: 1 },
    runtime: { intakeActive: false, playbackActive: false, queuedPlaybackCount: 0 },
    blockers: [],
    warnings: [actionable("Browser-source URLs will change", "Update OBS after restore.")]
  };
}

function actionable(summary: string, nextStep: string) {
  return { summary, cause: null, nextStep, severity: "warning" as const, occurredAt: null, referenceId: null, correction: null };
}

function backupFile(): File {
  return new File([JSON.stringify(backupArchive())], "configuration.streamjams-backup", { type: "application/json" });
}
