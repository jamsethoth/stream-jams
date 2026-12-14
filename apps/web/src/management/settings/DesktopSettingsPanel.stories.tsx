import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { createStoryManagementApi } from "../../stories/mock-apis.js";
import { createStoryAudioApi } from "../../stories/audio-fixtures.js";
import { allowActionErrorLogs } from "../../stories/expected-action-errors.js";
import { SettingsPanel } from "./SettingsPanel.js";
import type { SurfaceSettingsApi } from "./overlay-surfaces-api.js";

const api = createStoryManagementApi();
const surfaceApi: SurfaceSettingsApi = {
  load: async () => ({ surfaces: [], desktop: { available: false, displays: [], state: "unavailable", message: null }, desktopBindingState: "not-needed" }),
  save: async () => { throw new Error("No surface selected"); },
  retry: async () => { throw new Error("Desktop unavailable"); }
};
const meta = {
  tags: ["mantine-stage6b"],
  title: "Management/Settings/Desktop",
  component: SettingsPanel,
  args: { audioApi: createStoryAudioApi(), surfaceApi, managementApi: { ...api, getDesktopConfig: async () => ({ available: true, closeToTray: true, gpuAcceleration: true }) } }
} satisfies Meta<typeof SettingsPanel>;
export default meta;
type Story = StoryObj<typeof meta>;
export const CloseToTray: Story = {};
export const CloseQuits: Story = { args: { managementApi: { ...api, getDesktopConfig: async () => ({ available: true, closeToTray: false, gpuAcceleration: true }) } } };
export const GpuAccelerationOff: Story = { args: { managementApi: { ...api, getDesktopConfig: async () => ({ available: true, closeToTray: true, gpuAcceleration: false }) } } };
export const GpuChangeNeedsRestart: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("checkbox", { name: "Use GPU acceleration" }));
    await userEvent.click(canvas.getByRole("button", { name: "Save desktop settings" }));
    await expect(canvas.findByText("Restart Stream Jams to apply the GPU acceleration change.")).resolves.toBeVisible();
    await expect(canvas.getByRole("checkbox", { name: "Use GPU acceleration" })).not.toBeChecked();
  }
};
export const RuntimeUnavailable: Story = { args: { managementApi: api } };
export const Loading: Story = { args: { managementApi: { ...api, getDesktopConfig: () => new Promise(() => {}) } } };
export const LoadFailed: Story = { beforeEach: () => allowActionErrorLogs("Settings could not be loaded"), args: { managementApi: { ...api, getDesktopConfig: async () => { throw new Error("The desktop service is unavailable. Retry loading settings."); } } } };
export const Saving: Story = {
  args: { managementApi: { ...meta.args.managementApi, updateDesktopConfig: () => new Promise(() => {}) } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("checkbox", { name: "Close window to tray" }));
    await userEvent.click(canvas.getByRole("button", { name: "Save desktop settings" }));
    await expect(canvas.getByRole("checkbox", { name: "Close window to tray" })).toBeDisabled();
  }
};
export const SaveFailed: Story = {
  beforeEach: () => allowActionErrorLogs("Desktop settings could not be applied"),
  args: { managementApi: { ...meta.args.managementApi, updateDesktopConfig: async () => { throw new Error("The preference could not be written. Check data-folder permissions and retry."); } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("checkbox", { name: "Close window to tray" }));
    await userEvent.click(canvas.getByRole("button", { name: "Save desktop settings" }));
    await expect(canvas.findByText("The preference could not be written. Check data-folder permissions and retry.")).resolves.toBeVisible();
  }
};
