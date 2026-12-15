import type { BoxShadow } from "@stream-jams/core";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderManagement as render } from "../../test-support/render-management.js";
import { BoxShadowToggle, type BoxShadowPreset } from "./BoxShadowFields.js";

const subtle: BoxShadow = { offsetX: 0, offsetY: 4, blur: 12, spread: 0, color: "#00000033" };
const presets: readonly BoxShadowPreset[] = [{ value: "subtle", label: "Subtle", shadow: subtle }];
const select = () => screen.getByLabelText("Shadow preset", { selector: "select" });

afterEach(cleanup);

describe("BoxShadowToggle with presets", () => {
  it("names a matching preset, falls back to Custom, and reads a transparent color as Off", () => {
    const { rerender } = render(<BoxShadowToggle shadow={subtle} presets={presets} onChange={vi.fn()} />);
    expect(select()).toHaveValue("subtle");
    expect([...select().querySelectorAll("option")].map(option => option.textContent)).toEqual(["Off", "Subtle", "Custom"]);
    rerender(<BoxShadowToggle shadow={{ ...subtle, blur: 13 }} presets={presets} onChange={vi.fn()} />);
    expect(select()).toHaveValue("custom");
    rerender(<BoxShadowToggle shadow={{ ...subtle, blur: 13, color: "#FF000000" }} presets={presets} onChange={vi.fn()} />);
    expect(select()).toHaveValue("off");
  });

  it("applies a preset, turns off without losing the shape, and ignores Custom", () => {
    const onChange = vi.fn();
    render(<BoxShadowToggle shadow={{ ...subtle, blur: 13, color: "#FF0000AA" }} presets={presets} onChange={onChange} />);
    fireEvent.change(select(), { target: { value: "subtle" } });
    expect(onChange).toHaveBeenLastCalledWith(subtle);
    fireEvent.change(select(), { target: { value: "off" } });
    expect(onChange).toHaveBeenLastCalledWith({ ...subtle, blur: 13, color: "#FF000000" });
    onChange.mockClear();
    fireEvent.change(select(), { target: { value: "custom" } });
    expect(onChange).not.toHaveBeenCalled();
  });
});
