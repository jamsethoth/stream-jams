import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@mantine/core";
import { expect, fn, userEvent, within } from "storybook/test";
import {
  createStoryManagementApi,
  storyBackupArchive,
  storyBackupPreflight
} from "../../stories/mock-apis.js";
import type { ManagementApi } from "../management-api.js";
import type { AudioApi } from "../audio/audio-api.js";
import { SettingsPanel, type SettingsPanelProps } from "./SettingsPanel.js";
import { ManagementHttpError } from "../management-http-client.js";
import { allowActionErrorLogs } from "../../stories/expected-action-errors.js";
import { DirtyNavigationProvider, useManagementNavigation } from "../navigation/dirty-navigation.js";

const meta = {
  tags: ["mantine-stage6b", "mantine-stage6b-closure"],
  title: "Management/Settings/Backup and restore",
  component: SettingsPanel,
  args: { audioApi: createAudioStoryApi(), managementApi: createSettingsStoryApi(), surfaceApi: {
    load: async () => ({ surfaces: [], desktop: { available: false, displays: [], state: "unavailable", message: null }, desktopBindingState: "not-needed" }),
    save: async () => { throw new Error("No surface selected"); }, retry: async () => { throw new Error("Desktop unavailable"); }
  } },
  parameters: { layout: "fullscreen" }
} satisfies Meta<typeof SettingsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Overview: Story = {};

export const EventReplayExpanded: Story = {
  args: { managementApi: createSettingsStoryApi({ getEventBusSettings: async () => ({ replayAgeSeconds: 120 }), saveEventBusSettings: async (settings) => settings }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText("Event replay"));
    await expect(await canvas.findByRole("combobox", { name: "Replay age" })).toHaveValue("120");
  }
};

export const AudioSaveAndLeaveFailure: Story = {
  beforeEach: () => allowActionErrorLogs("Audio output was not saved"),
  args: { audioApi: { ...createAudioStoryApi(), updateRoute: fn(async () => { throw new ManagementHttpError("Device settings could not be written", "AUDIO_SAVE_FAILED", "ref-disposable-story", "Reconnect the selected endpoint, then retry."); }) } },
  render: args => <DirtyNavigationProvider><NavigationSaveScenario {...args} /></DirtyNavigationProvider>,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText(/^Audio outputs ·/));
    const name = await canvas.findByRole("textbox", { name: "Output name" });
    await userEvent.clear(name); await userEvent.type(name, "Retained failed draft");
    await userEvent.click(canvas.getByRole("button", { name: "Open Diagnostics" }));
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Leave with unsaved changes?" }));
    await userEvent.click(dialog.getByRole("button", { name: "Save and leave" }));
    await expect(await dialog.findByRole("alert")).toHaveTextContent("ref-disposable-story");
    await expect(dialog.getByRole("alert")).toHaveTextContent("Reconnect the selected endpoint, then retry.");
    await expect(args.audioApi?.updateRoute).toHaveBeenCalledTimes(1);
    await expect(within(document.body).getAllByRole("alert")).toHaveLength(1);
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await expect(name).toHaveValue("Retained failed draft");
  }
};

function NavigationSaveScenario(props: SettingsPanelProps) {
  const navigation = useManagementNavigation();
  return <><Button onClick={() => navigation.requestNavigation({ id: "diagnostics" })}>Open Diagnostics</Button><SettingsPanel {...props} />{navigation.guard}</>;
}

export const AudioRebindSaveAndLeaveReview: Story = {
  beforeEach: () => allowActionErrorLogs("Audio output was not saved"),
  tags: ["mantine-stage6b-fix"],
  args: { audioApi: { ...createAudioStoryApi(), updateRoute: fn(async (routeId: string, input: Parameters<AudioApi["updateRoute"]>[1]) => {
    if (!input.confirmLiveImpact) throw new ManagementHttpError("Changing this binding affects saved items", "AUDIO_ROUTE_CONFIRMATION_REQUIRED", "ref-disposable-rebind", "Review the affected items, then confirm the binding change.", [], [{ moduleId: "alerts", ownerId: "alert-a", ownerName: "New follower", variantId: null }]);
    return { id: routeId, name: "Retained rebind draft", deviceId: null, deviceLabel: null, autoFollowDeviceName: false };
  }) } },
  render: args => <DirtyNavigationProvider><NavigationSaveScenario {...args} /></DirtyNavigationProvider>,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText(/^Audio outputs ·/));
    const name = await canvas.findByRole("textbox", { name: "Output name" });
    await userEvent.clear(name); await userEvent.type(name, "Retained rebind draft");
    const device = canvas.getByRole("combobox", { name: "Output device" });
    await userEvent.selectOptions(device, "");
    await userEvent.click(canvas.getByRole("button", { name: "Open Diagnostics" }));
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Leave with unsaved changes?" }));
    await userEvent.click(dialog.getByRole("button", { name: "Save and leave" }));
    await expect(await dialog.findByRole("alert")).toHaveTextContent("ref-disposable-rebind");
    await expect(dialog.getByRole("alert")).toHaveTextContent("Review the affected items, then confirm the binding change.");
    await expect(within(document.body).getAllByRole("alert")).toHaveLength(1);
    await expect(args.audioApi?.updateRoute).toHaveBeenCalledTimes(1);
    await expect(args.audioApi?.updateRoute).toHaveBeenCalledWith("route-a", { name: "Retained rebind draft", deviceId: null, confirmLiveImpact: false });
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await expect(name).toHaveValue("Retained rebind draft");
    await expect(device).toHaveValue("");
    await expect(canvas.getByText("Confirm affected items before rebinding")).toBeVisible();
    await expect(canvas.getByText("Alerts: New follower")).toBeVisible();
    await expect(args.audioApi?.updateRoute).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole("button", { name: "Confirm binding change" }));
    await expect(args.audioApi?.updateRoute).toHaveBeenLastCalledWith("route-a", { name: "Retained rebind draft", deviceId: null, confirmLiveImpact: true });
    await expect(await canvas.findByRole("status")).toHaveTextContent("Retained rebind draft saved.");
  }
};

export const CollapsedServerDraftRemainsAvailable: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const summary = await canvas.findByText("Server settings");
    await userEvent.click(summary);
    const port = canvas.getByRole("spinbutton", { name: "Port" });
    await userEvent.clear(port);
    await userEvent.type(port, "40123");
    await userEvent.click(summary);
    await expect(port).not.toBeVisible();
    await userEvent.click(summary);
    await expect(port).toHaveValue(40123);
    await expect(canvas.getByRole("button", { name: "Save server settings" })).toBeEnabled();
  }
};

export const InitialLoadFailure: Story = {
  beforeEach: () => allowActionErrorLogs("Settings could not be loaded"),
  args: {
    managementApi: createSettingsStoryApi({
      getServerConfig: async () => { throw new Error("The local service is unavailable."); }
    })
  }
};

export const ExportReady: Story = {
  args: {
    managementApi: createSettingsStoryApi({ exportConfigurationBackup: fn(async () => storyBackupArchive()) })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText("Data and backup"));
    await userEvent.click(await canvas.findByRole("button", { name: "Export backup" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("Backup exported");
  }
};

export const RestoreValidation: Story = {
  args: {
    managementApi: createSettingsStoryApi({
      preflightConfigurationRestore: async () => ({
        ...storyBackupPreflight(),
        state: "invalid",
        blockers: [problem("Backup asset checksum does not match", "Export a new backup and try again.")]
      })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText("Data and backup"));
    await userEvent.upload(await canvas.findByLabelText("Backup file"), backupFile());
    await expect(await canvas.findByText("Backup asset checksum does not match")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Restore configuration" })).not.toBeInTheDocument();
  }
};

export const LiveBlockedRestore: Story = {
  args: {
    managementApi: createSettingsStoryApi({
      preflightConfigurationRestore: async () => ({
        ...storyBackupPreflight(),
        state: "blocked-live",
        runtime: { intakeActive: true, playbackActive: true, queuedPlaybackCount: 2 },
        blockers: [problem("Restore is blocked while Stream Jams is live", "Stop event intake and wait for playback to finish.")]
      })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText("Data and backup"));
    await userEvent.upload(await canvas.findByLabelText("Backup file"), backupFile());
    await expect(await canvas.findByText("Restore is blocked while Stream Jams is live")).toBeVisible();
  }
};

export const SafetyBackupFailure: Story = {
  beforeEach: () => allowActionErrorLogs("Configuration was not restored"),
  args: {
    managementApi: createSettingsStoryApi({
      restoreConfiguration: async () => {
        throw new ManagementHttpError("Safety backup could not be created. Check storage permissions and try again. (SAFETY_BACKUP_FAILED, ref_story_backup)", "SAFETY_BACKUP_FAILED", "ref_story_backup");
      }
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText("Data and backup"));
    await userEvent.upload(await canvas.findByLabelText("Backup file"), backupFile());
    await userEvent.type(await canvas.findByLabelText("Type RESTORE to confirm"), "RESTORE");
    await userEvent.click(canvas.getByRole("button", { name: "Restore configuration" }));
    await expect(await canvas.findByText("Configuration was not restored")).toBeVisible();
    await expect(canvas.getByText("ref_story_backup")).toBeVisible();
  }
};

export const RouteKeyWarning: Story = {
  args: {
    managementApi: createSettingsStoryApi({
      restoreConfiguration: async () => ({
        state: "completed",
        safetyBackupPath: "C:/Users/James/.stream-jams/backups/pre-restore.streamjams-backup",
        restored: storyBackupPreflight().impact!,
        regeneratedOutputs: [{ label: "Landscape live", url: "http://127.0.0.1:39187/overlay/modules/alerts/live/new-key" }],
        reconnectProviders: ["Twitch"],
        warnings: [problem("Browser-source URLs changed", "Update every affected source in OBS before going live.")]
      })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText("Data and backup"));
    await userEvent.upload(await canvas.findByLabelText("Backup file"), backupFile());
    await userEvent.type(await canvas.findByLabelText("Type RESTORE to confirm"), "RESTORE");
    await userEvent.click(canvas.getByRole("button", { name: "Restore configuration" }));
    await expect(await canvas.findByText("Update browser-source URLs")).toBeVisible();
    await expect(canvas.getByText("Reconnect Twitch")).toBeVisible();
  }
};

export const MaintenanceSuccess: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText("Data and backup"));
    await userEvent.click(await canvas.findByRole("button", { name: "Open data folder" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("Data folder opened");
    await userEvent.click(canvas.getByRole("button", { name: "Clear old logs now" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("2 old log files cleared");
  }
};

export const MaintenanceBusy: Story = {
  args: {
    managementApi: createSettingsStoryApi({ clearOldLogs: fn(() => new Promise<never>(() => undefined)) })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText("Data and backup"));
    await userEvent.click(await canvas.findByRole("button", { name: "Clear old logs now" }));
    await expect(canvas.getByRole("button", { name: "Clearing old logs..." })).toBeDisabled();
  }
};

export const MaintenanceFailure: Story = {
  beforeEach: () => allowActionErrorLogs("Data folder was not opened"),
  args: {
    managementApi: createSettingsStoryApi({
      openDataFolder: fn(async () => {
        throw new ManagementHttpError("A server error occurred. Use the error ID to find details in backend logs. (INTERNAL_SERVER_ERROR, err_story_folder)", "INTERNAL_SERVER_ERROR", "err_story_folder");
      })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText("Data and backup"));
    await userEvent.click(await canvas.findByRole("button", { name: "Open data folder" }));
    await expect(await canvas.findByText("Data folder was not opened")).toBeVisible();
    await expect(canvas.getByText("err_story_folder")).toBeVisible();
  }
};

function createSettingsStoryApi(overrides: Partial<ManagementApi> = {}): ManagementApi {
  return createStoryManagementApi({
    openDataFolder: fn(async () => ({ dataDirectory: "C:/Users/James/.stream-jams/data" })),
    clearOldLogs: fn(async () => ({ deletedCount: 2 })),
    ...overrides
  });
}

function createAudioStoryApi(): AudioApi {
  return {
    getStatus: fn(async () => ({
      capability: { available: true, devices: [{ deviceId: "endpoint-a", label: "USB headphones" }], reason: null, nextStep: null },
      muted: false,
      routes: [{ route: { id: "route-a", name: "Headphones", deviceId: "endpoint-a", deviceLabel: "USB headphones", autoFollowDeviceName: false }, state: "ready" as const, automaticBindingState: "not-needed" as const }]
    })),
    createRoute: fn(),
    updateRoute: fn(),
    deleteRoute: fn(),
    testRoute: fn(),
    retry: fn()
  };
}

function backupFile(): File {
  return new File([JSON.stringify(storyBackupArchive())], "stream-jams.streamjams-backup", { type: "application/json" });
}

function problem(summary: string, nextStep: string) {
  return { summary, cause: null, nextStep, severity: "warning" as const, occurredAt: null, referenceId: null, correction: null };
}
