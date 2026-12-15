import { renderManagement as render } from "../../test-support/render-management.js";
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AudioOutputStatus } from "@stream-jams/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ManagementHttpError } from "../management-http-client.js";
import type { AudioApi } from "./audio-api.js";
import { AudioOutputsPanel } from "./AudioOutputsPanel.js";

describe("AudioOutputsPanel", () => {
  it("retains a pending deletion review, one scoped failure and fresh-review focus", async () => {
    const user = userEvent.setup();
    let reject!: (cause: unknown) => void;
    const deleteRoute = vi.fn().mockImplementationOnce(() => new Promise<void>((_resolve, fail) => { reject = fail; })).mockResolvedValue(undefined);
    render(<AudioOutputsPanel audioApi={createApi({ deleteRoute, getStatus: vi.fn().mockResolvedValueOnce(status()).mockResolvedValue(status({ routes: [] })) })} />);
    const trigger = await screen.findByRole("button", { name: "Delete Headphones" });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog");
    await user.dblClick(within(dialog).getByRole("button", { name: "Delete output" }));
    expect(deleteRoute).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(dialog).toBeVisible();
    reject(new ManagementHttpError("Audio service unavailable", "UNAVAILABLE", "fixture-audio-delete", "Check the local service."));
    const error = await within(dialog).findByRole("alert");
    expect(error).toHaveTextContent("fixture-audio-delete");
    expect(error.closest(".management-toast")).toBeNull();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(trigger).toHaveFocus());
    await user.click(trigger);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete output" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(deleteRoute).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Audio outputs" })).toHaveFocus());
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it("embedded in Settings, names the region without a repeated heading and returns focus to its description", async () => {
    const user = userEvent.setup();
    const deleteRoute = vi.fn().mockResolvedValue(undefined);
    render(<AudioOutputsPanel audioApi={createApi({ deleteRoute, getStatus: vi.fn().mockResolvedValueOnce(status()).mockResolvedValue(status({ routes: [] })) })} embedded />);
    await user.click(await screen.findByRole("button", { name: "Delete Headphones" }));
    expect(screen.getByRole("region", { name: "Audio outputs" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Audio outputs" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete output" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByText("Name local playback destinations once, then select them from alert settings.")).toHaveFocus());
  });

  it("creates and edits named routes only after explicit saves, without playing on selection", async () => {
    const user = userEvent.setup();
    const api = createApi();
    render(<AudioOutputsPanel audioApi={api} />);

    await user.type(await screen.findByLabelText("New output name"), "Stream headphones");
    expect(screen.getByRole("heading", { name: "Audio outputs" })).toBeVisible();
    await user.selectOptions(screen.getByLabelText("New output device"), "endpoint-b");
    await user.click(screen.getAllByRole("checkbox", { name: "Automatically follow this device name" })[0]!);
    expect(api.testRoute).not.toHaveBeenCalled();
    expect(api.createRoute).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Create output" }));
    expect(api.createRoute).toHaveBeenCalledWith({ name: "Stream headphones", deviceId: "endpoint-b", autoFollowDeviceName: true });

    const route = await screen.findByRole("group", { name: "Headphones audio output" });
    await user.clear(within(route).getByLabelText("Output name"));
    await user.type(within(route).getByLabelText("Output name"), "Private mix");
    await user.selectOptions(within(route).getByLabelText("Output device"), "endpoint-b");
    expect(api.updateRoute).not.toHaveBeenCalled();
    expect(api.testRoute).not.toHaveBeenCalled();
    await user.click(within(route).getByRole("button", { name: "Save output" }));
    expect(api.updateRoute).toHaveBeenCalledWith("route-a", {
      name: "Private mix", deviceId: "endpoint-b", confirmLiveImpact: false
    });
  });

  it("keeps automatic matching opt-in and unavailable until a device is selected", async () => {
    const user = userEvent.setup();
    render(<AudioOutputsPanel audioApi={createApi()} />);
    const checkbox = (await screen.findAllByRole("checkbox", { name: "Automatically follow this device name" }))[0]!;
    expect(checkbox).not.toBeChecked();
    expect(checkbox).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("New output device"), "endpoint-b");
    expect(checkbox).toBeEnabled();
  });

  it("keeps a route draft during polling and marks retained status stale after a refresh failure", async () => {
    const user = userEvent.setup();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const getStatus = vi.fn().mockResolvedValueOnce(status()).mockRejectedValueOnce(new Error("Device scan unavailable"));
    const api = createApi({ getStatus });
    render(<AudioOutputsPanel audioApi={api} />);

    const name = await screen.findByLabelText("Output name");
    await user.clear(name);
    await user.type(name, "Unsaved name");
    await screen.findByText("Ready");
    await waitFor(() => expect(getStatus).toHaveBeenCalledTimes(1));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await vi.advanceTimersByTimeAsync(4_000);
    expect(await screen.findByText("Audio output status is stale")).toBeVisible();
    expect(name).toHaveValue("Unsaved name");

    const stale = screen.getByText("Audio output status is stale").closest("section")!;
    expect(stale).toHaveTextContent("Device scan unavailable");
    const reference = within(stale).getByRole("link", { name: "Open Diagnostics" }).getAttribute("href");
    await user.type(name, " again");
    expect(within(stale).getByRole("link", { name: "Open Diagnostics" })).toHaveAttribute("href", reference!);
    expect(log.mock.calls.filter(([line]) => String(line).endsWith("] Audio output status is stale"))).toHaveLength(1);
  });

  it("confirms deletion and shows module-qualified owner names from a conflict", async () => {
    const user = userEvent.setup();
    const api = createApi({
      deleteRoute: vi.fn(async () => {
        throw new ManagementHttpError(
          "This route is still referenced by alerts. (AUDIO_ROUTE_REFERENCED)",
          "AUDIO_ROUTE_REFERENCED",
          null,
          "Remove the route from the listed alerts before deleting it.",
          [{ alertId: "alert-a", name: "New follower" }, { alertId: "alert-b", name: "Big raid" }],
          [
            { moduleId: "alerts", ownerId: "alert-a", ownerName: "New follower", variantId: null },
            { moduleId: "alerts", ownerId: "alert-b", ownerName: "Big raid", variantId: null },
            { moduleId: "screen-effects", ownerId: "effect-a", ownerName: "Jump scare", variantId: "variant-a" }
          ]
        );
      })
    });
    render(<AudioOutputsPanel audioApi={api} />);

    await user.click(await screen.findByRole("button", { name: "Delete Headphones" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/cannot be undone/i)).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Delete output" }));
    expect(await screen.findByText("Alerts: New follower")).toBeVisible();
    expect(screen.getByText("Alerts: Big raid")).toBeVisible();
    expect(screen.getByText("Screen Effects: Jump scare")).toBeVisible();
    expect(screen.getByText("Remove the route from the listed alerts before deleting it.")).toBeVisible();
  });

  it("requires affected-alert confirmation before rebinding a referenced route", async () => {
    const user = userEvent.setup();
    const updateRoute = vi.fn()
      .mockRejectedValueOnce(new ManagementHttpError(
        "Changing this binding affects alerts using the route. (AUDIO_ROUTE_CONFIRMATION_REQUIRED)",
        "AUDIO_ROUTE_CONFIRMATION_REQUIRED",
        null,
        "Review the listed alerts and confirm the binding change.",
        [{ alertId: "alert-a", name: "New follower" }]
      ))
      .mockResolvedValueOnce({ id: "route-a", name: "Headphones", deviceId: "endpoint-b", deviceLabel: "Stream speakers", autoFollowDeviceName: false });
    const api = createApi({ updateRoute });
    render(<AudioOutputsPanel audioApi={api} />);

    const route = await screen.findByRole("group", { name: "Headphones audio output" });
    await user.selectOptions(within(route).getByLabelText("Output device"), "endpoint-b");
    await user.click(within(route).getByRole("button", { name: "Save output" }));
    expect(await screen.findByText("Confirm affected items before rebinding")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("Confirm affected items before rebinding");
    expect(screen.getByText("Alerts: New follower")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Confirm binding change" }));
    expect(updateRoute).toHaveBeenLastCalledWith("route-a", {
      deviceId: "endpoint-b", confirmLiveImpact: true
    });
    expect(await screen.findByText("Headphones saved.")).toBeVisible();
  });

  it("omits an unchanged unavailable device binding from a name-only save", async () => {
    const user = userEvent.setup();
    const api = createApi({
      getStatus: vi.fn(async () => status({
        capability: { available: false, devices: [], reason: "desktop-unavailable", nextStep: "Open the desktop app." },
        routes: [{ route: { id: "route-a", name: "Headphones", deviceId: "endpoint-gone", deviceLabel: "Unplugged headset", autoFollowDeviceName: false }, state: "unavailable", automaticBindingState: "not-needed" }]
      }))
    });
    render(<AudioOutputsPanel audioApi={api} />);

    const name = await screen.findByLabelText("Output name");
    await user.clear(name);
    await user.type(name, "Renamed headphones");
    await user.click(screen.getByRole("button", { name: "Save output" }));

    expect(api.updateRoute).toHaveBeenCalledWith("route-a", {
      name: "Renamed headphones", confirmLiveImpact: false
    });
  });

  it("locks mutations during save, then refreshes without waiting for a stale scan whose late result is discarded", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup();
    let finishStalePoll: ((value: AudioOutputStatus) => void) | undefined;
    let finishSave: (() => void) | undefined;
    const getStatus = vi.fn()
      .mockResolvedValueOnce(status())
      .mockImplementationOnce(() => new Promise((resolve) => { finishStalePoll = resolve; }))
      .mockResolvedValueOnce(status({ routes: [{ route: { id: "route-a", name: "Private mix", deviceId: "endpoint-a", deviceLabel: "USB headphones", autoFollowDeviceName: false }, state: "ready", automaticBindingState: "not-needed" }] }));
    const saved = createApi().updateRoute;
    const updateRoute = vi.fn((id: string, input: Parameters<AudioApi["updateRoute"]>[1]) => new Promise<Awaited<ReturnType<AudioApi["updateRoute"]>>>((resolve) => {
      finishSave = () => { void saved(id, input).then(resolve); };
    }));
    const api = createApi({ getStatus, updateRoute });
    render(<AudioOutputsPanel audioApi={api} />);
    const name = await screen.findByLabelText("Output name");
    await user.clear(name);
    await user.type(name, "Private mix");
    await vi.advanceTimersByTimeAsync(4_000);
    expect(getStatus).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole("button", { name: "Save output" }));
    await waitFor(() => expect(api.updateRoute).toHaveBeenCalledOnce());
    expect(screen.getByLabelText("New output name")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete Headphones" })).toBeDisabled();

    await act(async () => { finishSave?.(); });
    await waitFor(() => expect(getStatus).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByLabelText("New output name")).toBeEnabled());
    await act(async () => { finishStalePoll?.(status()); });
    await waitFor(() => expect(name).toHaveValue("Private mix"));
  });

  it("explains unavailable and missing devices, retries the player, and reports muted tests", async () => {
    const user = userEvent.setup();
    const api = createApi({
      getStatus: vi.fn(async () => status({
        capability: { available: false, devices: [], reason: "desktop-unavailable", nextStep: "Open the desktop app and retry." },
        muted: true,
        routes: [{ route: { id: "route-a", name: "Headphones", deviceId: "gone", deviceLabel: "Old headset", autoFollowDeviceName: false }, state: "unavailable", automaticBindingState: "not-needed" }]
      })),
      testRoute: vi.fn(async () => ({ routeId: "route-a", muted: true }))
    });
    render(<AudioOutputsPanel audioApi={api} />);

    expect(await screen.findByText("Open the desktop app and retry.")).toBeVisible();
    expect(await screen.findByText("Unavailable")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Retry audio player" }));
    expect(api.retry).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Test Headphones" })).toBeDisabled();
  });

  it("announces that an explicit test was muted", async () => {
    const user = userEvent.setup();
    const api = createApi({ testRoute: vi.fn(async () => ({ routeId: "route-a", muted: true })) });
    render(<AudioOutputsPanel audioApi={api} />);

    await user.click(await screen.findByRole("button", { name: "Test Headphones" }));
    expect(await screen.findByRole("status")).toHaveTextContent("test completed while Alerts audio was muted");
  });
});

function createApi(overrides: Partial<AudioApi> = {}): AudioApi {
  return {
    getStatus: vi.fn(async () => status()),
    createRoute: vi.fn(async ({ name, deviceId, autoFollowDeviceName }) => ({ id: "route-new", name, deviceId, deviceLabel: deviceId === null ? null : "Stream speakers", autoFollowDeviceName })),
    updateRoute: vi.fn(async (id, input) => ({ id, name: input.name ?? "Headphones", deviceId: input.deviceId ?? "endpoint-a", deviceLabel: "USB headphones", autoFollowDeviceName: input.autoFollowDeviceName ?? false })),
    deleteRoute: vi.fn(async () => undefined),
    testRoute: vi.fn(async (routeId) => ({ routeId, muted: false })),
    retry: vi.fn(async () => undefined),
    ...overrides
  };
}

function status(overrides: Partial<AudioOutputStatus> = {}): AudioOutputStatus {
  return {
    capability: { available: true, devices: [{ deviceId: "endpoint-a", label: "USB headphones" }, { deviceId: "endpoint-b", label: "Stream speakers" }], reason: null, nextStep: null },
    muted: false,
    routes: [{ route: { id: "route-a", name: "Headphones", deviceId: "endpoint-a", deviceLabel: "USB headphones", autoFollowDeviceName: false }, state: "ready", automaticBindingState: "not-needed" }],
    ...overrides
  };
}
