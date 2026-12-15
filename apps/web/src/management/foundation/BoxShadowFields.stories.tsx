import { TextInput } from "@mantine/core";
import type { BoxShadow } from "@stream-jams/core";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { BoxShadowInputs, BoxShadowToggle } from "./BoxShadowFields.js";

const defaultShadow: BoxShadow = { offsetX: 0, offsetY: 8, blur: 24, spread: 0, color: "#0000006B" };

function ShadowFields({ onChange }: { readonly onChange: (shadow: BoxShadow) => void }) {
  const [shadow, setShadow] = useState(defaultShadow);
  const change = (next: BoxShadow) => { setShadow(next); onChange(next); };
  return <div style={{ display: "grid", gap: 12, maxWidth: 320 }}>
    <BoxShadowToggle shadow={shadow} onShadow={defaultShadow} onChange={change} />
    <BoxShadowInputs shadow={shadow} onChange={change}
      numberInput={({ label, min, max }, value, set) => <TextInput label={label} type="number" min={min} max={max} step={1} value={value} onChange={event => set(Number(event.currentTarget.value))} />}
      colorInput={(color, set) => <TextInput label="Shadow color" value={color} onChange={event => set(event.currentTarget.value)} />} />
  </div>;
}

const meta = { title: "Management/Box Shadow Fields", component: ShadowFields, args: { onChange: fn() } } satisfies Meta<typeof ShadowFields>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The shared card shadow fields: limits from the core schema, and Off keeps the shape while On restores the default. */
export const OnOffAndLimits: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText("Shadow X (px)")).toHaveAttribute("min", "-128");
    await expect(canvas.getByLabelText("Shadow spread (px)")).toHaveAttribute("max", "64");
    await userEvent.selectOptions(canvas.getByLabelText("Shadow"), "off");
    await expect(args.onChange).toHaveBeenLastCalledWith({ ...defaultShadow, color: "#00000000" });
    await expect(canvas.getByLabelText("Shadow color")).toHaveValue("#00000000");
    await userEvent.selectOptions(canvas.getByLabelText("Shadow"), "on");
    await expect(args.onChange).toHaveBeenLastCalledWith(defaultShadow);
  }
};
