import type { AudioOutputStatus } from "@stream-jams/core";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { allowActionErrorLogs } from "../../stories/expected-action-errors.js";
import { expect, fn, userEvent, within } from "storybook/test";
import { ManagementHttpError } from "../management-http-client.js";
import type { AudioApi } from "./audio-api.js";
import { AudioOutputsPanel } from "./AudioOutputsPanel.js";

const meta = {
  tags: ["mantine-stage6b-closure", "mantine-stage6b", "mantine-stage5"],
  title: "Management/Settings/Audio outputs",
  component: AudioOutputsPanel,
  args: { audioApi: createAudioApi() },
  parameters: { layout: "fullscreen" }
} satisfies Meta<typeof AudioOutputsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LoadedRoutes: Story = {};

export const DeviceSelectionRemainsAnExplicitDraft: Story = {
  args: { audioApi: createAudioApi() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByRole("textbox", { name: "New output name" }), "Disposable monitor");
    const device = canvas.getByRole("combobox", { name: "New output device" });
    await userEvent.selectOptions(device, within(device).getAllByRole("option")[1]!);
    await userEvent.click(canvas.getAllByRole("checkbox", { name: "Automatically follow this device name" })[0]!);
    await expect(args.audioApi.createRoute).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Create output" }));
    await expect(args.audioApi.createRoute).toHaveBeenCalledWith(expect.objectContaining({ name: "Disposable monitor", autoFollowDeviceName: true }));
  }
};

export const Empty: Story = {
  args: { audioApi: createAudioApi({ getStatus: fn(async () => status({ routes: [] })) }) }
};

export const Loading: Story = {
  args: { audioApi: createAudioApi({ getStatus: fn(() => new Promise<never>(() => undefined)) }) }
};

export const InitialLoadError: Story = {
  beforeEach: () => allowActionErrorLogs("Audio outputs could not be loaded"),
  args: { audioApi: createAudioApi({ getStatus: fn(async () => { throw new Error("The local audio service is unavailable."); }) }) }
};

export const DesktopUnavailable: Story = {
  args: {
    audioApi: createAudioApi({
      getStatus: fn(async () => status({
        capability: { available: false, devices: [], reason: "desktop-unavailable", nextStep: "Open or restart the desktop app, then retry." },
        routes: [{ route: { id: "route-a", name: "Headphones", deviceId: "endpoint-gone", deviceLabel: "USB headphones", autoFollowDeviceName: true }, state: "unavailable", automaticBindingState: "no-match" }]
      }))
    })
  }
};

export const AutomaticallyRebound: Story = {
  args: { audioApi: createAudioApi({ getStatus: fn(async () => status({ routes: [{ route: { id: "route-a", name: "Headphones", deviceId: "endpoint-b", deviceLabel: "USB headphones", autoFollowDeviceName: true }, state: "ready", automaticBindingState: "rebound" }] })) }) }
};

export const AmbiguousExactName: Story = {
  args: { audioApi: createAudioApi({ getStatus: fn(async () => status({ routes: [{ route: { id: "route-a", name: "Headphones", deviceId: "endpoint-gone", deviceLabel: "USB headphones", autoFollowDeviceName: true }, state: "missing-device", automaticBindingState: "ambiguous" }] })) }) }
};

export const DeletionConflict: Story = {
  beforeEach: () => allowActionErrorLogs("Audio output was not deleted"),
  args: {
    audioApi: createAudioApi({
      deleteRoute: fn(async () => {
        throw new ManagementHttpError(
          "This route is still referenced by alerts. (AUDIO_ROUTE_REFERENCED)",
          "AUDIO_ROUTE_REFERENCED",
          null,
          "Remove the route from the listed alerts before deleting it.",
          [{ alertId: "alert-follow", name: "New follower" }, { alertId: "alert-raid", name: "Large raid" }]
        );
      })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Delete Headphones" }));
    await userEvent.click(within(document.body).getByRole("button", { name: "Delete output" }));
    const dialog = within(within(document.body).getByRole("dialog"));
    await expect(await dialog.findByRole("alert")).toHaveTextContent("Remove the route");
    await expect(dialog.getByText("Alerts: New follower")).toBeVisible();
    await expect(dialog.getByText("Alerts: Large raid")).toBeVisible();
  }
};

export const PendingDeletionReview: Story = {
  args: { audioApi: createAudioApi({ deleteRoute: fn(() => new Promise<void>(() => undefined)) }) },
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole("button", { name: "Delete Headphones" }));
    const dialog = within(await within(document.body).findByRole("dialog"));
    await userEvent.click(dialog.getByRole("button", { name: "Delete output" }));
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await expect(dialog.getByText(/cannot be undone/)).toBeVisible();
  }
};

export const TestCompletedWhileMuted: Story = {
  args: {
    audioApi: createAudioApi({
      getStatus: fn(async () => status({ muted: true })),
      testRoute: fn(async (routeId) => ({ routeId, muted: true }))
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Test Headphones" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("test completed while Alerts audio was muted");
  }
};

function createAudioApi(overrides: Partial<AudioApi> = {}): AudioApi {
  return {
    getStatus: fn(async () => status()),
    createRoute: fn(async ({ name, deviceId, autoFollowDeviceName }) => ({ id: "route-new", name, deviceId, deviceLabel: deviceId === null ? null : "Broadcast speakers", autoFollowDeviceName })),
    updateRoute: fn(async (routeId, input) => ({ id: routeId, name: input.name ?? "Headphones", deviceId: input.deviceId ?? "endpoint-a", deviceLabel: "USB headphones", autoFollowDeviceName: input.autoFollowDeviceName ?? false })),
    deleteRoute: fn(async () => undefined),
    testRoute: fn(async (routeId) => ({ routeId, muted: false })),
    retry: fn(async () => undefined),
    ...overrides
  };
}

function status(overrides: Partial<AudioOutputStatus> = {}): AudioOutputStatus {
  return {
    capability: {
      available: true,
      devices: [
        { deviceId: "endpoint-a", label: "USB headphones" },
        { deviceId: "endpoint-b", label: "Broadcast speakers" }
      ],
      reason: null,
      nextStep: null
    },
    muted: false,
    routes: [
      { route: { id: "route-a", name: "Headphones", deviceId: "endpoint-a", deviceLabel: "USB headphones", autoFollowDeviceName: true }, state: "ready", automaticBindingState: "not-needed" },
      { route: { id: "route-b", name: "Private monitor", deviceId: "endpoint-gone", deviceLabel: "Wave Link SFX", autoFollowDeviceName: true }, state: "missing-device", automaticBindingState: "no-match" },
      { route: { id: "route-c", name: "Studio speakers", deviceId: null, deviceLabel: null, autoFollowDeviceName: false }, state: "unbound", automaticBindingState: "not-needed" }
    ],
    ...overrides
  };
}
