import { NativeSelect } from "@mantine/core";
import { boxShadowLimits, boxShadowVisible, type BoxShadow } from "@stream-jams/core";
import { Fragment, type ReactNode } from "react";

/*
 * The card shadow fields every module editor shows (Timers, Videos, Music). The labels, limits and
 * Off rule live here; each editor passes the input widgets that keep its own commit and error behaviour.
 */

export interface BoxShadowNumberField { readonly key: "offsetX" | "offsetY" | "blur" | "spread"; readonly label: string; readonly min: number; readonly max: number }
export const boxShadowNumberFields: readonly BoxShadowNumberField[] = [
  { key: "offsetX", label: "Shadow X (px)", ...boxShadowLimits.offsetPx }, { key: "offsetY", label: "Shadow Y (px)", ...boxShadowLimits.offsetPx },
  { key: "blur", label: "Shadow blur (px)", ...boxShadowLimits.blurPx }, { key: "spread", label: "Shadow spread (px)", ...boxShadowLimits.spreadPx }
];

/** Off keeps the shape; a fully transparent color means no shadow. */
export const withoutBoxShadow = (shadow: BoxShadow): BoxShadow => ({ ...shadow, color: `${shadow.color.slice(0, 7)}00` });

export interface BoxShadowPreset { readonly value: string; readonly label: string; readonly shadow: BoxShadow }
const sameShadow = (a: BoxShadow, b: BoxShadow) => a.offsetX === b.offsetX && a.offsetY === b.offsetY && a.blur === b.blur && a.spread === b.spread && a.color === b.color;

/**
 * Without presets: "Shadow" On/Off, where On restores `onShadow`. With presets: "Shadow preset"
 * Off, the presets, then Custom for any other visible shadow (choosing Custom changes nothing).
 */
export function BoxShadowToggle(props: { readonly shadow: BoxShadow; readonly onChange: (shadow: BoxShadow) => void }
  & ({ readonly onShadow: BoxShadow; readonly presets?: never } | { readonly presets: readonly BoxShadowPreset[]; readonly onShadow?: never })) {
  const { shadow, onChange, presets } = props;
  const options = presets === undefined ? [{ value: "on", label: "On" }, { value: "off", label: "Off" }] : [{ value: "off", label: "Off" }, ...presets, { value: "custom", label: "Custom" }];
  const value = !boxShadowVisible(shadow) ? "off" : presets === undefined ? "on" : presets.find(preset => sameShadow(preset.shadow, shadow))?.value ?? "custom";
  return <NativeSelect label={presets === undefined ? "Shadow" : "Shadow preset"} value={value} onChange={event => {
    const next = event.currentTarget.value;
    if (next === "off") onChange(withoutBoxShadow(shadow));
    else if (props.presets === undefined) onChange(props.onShadow);
    else { const preset = props.presets.find(candidate => candidate.value === next); if (preset !== undefined) onChange(preset.shadow); }
  }}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</NativeSelect>;
}

/** The four bounded numbers, then the color. `numbersClassName` wraps the numbers in their own element, as Music's grid does. */
export function BoxShadowInputs({ shadow, onChange, numberInput, colorInput, numbersClassName }: {
  readonly shadow: BoxShadow; readonly onChange: (shadow: BoxShadow) => void;
  readonly numberInput: (field: BoxShadowNumberField, value: number, onValue: (value: number) => void) => ReactNode;
  readonly colorInput: (value: string, onValue: (color: string) => void) => ReactNode;
  readonly numbersClassName?: string;
}) {
  const numbers = boxShadowNumberFields.map(field => <Fragment key={field.key}>{numberInput(field, shadow[field.key], value => onChange({ ...shadow, [field.key]: value }))}</Fragment>);
  return <>{numbersClassName === undefined ? numbers : <div className={numbersClassName}>{numbers}</div>}{colorInput(shadow.color, color => onChange({ ...shadow, color }))}</>;
}
