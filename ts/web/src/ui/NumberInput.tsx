import { useState } from "react";

/**
 * A number field that lets its text be edited freely. Valid, in-range numbers are
 * reported as they're typed; anything else waits for blur, which clamps it into range
 * or restores the last value.
 */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step,
  integer,
  ...rest
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Round to a whole number when committing */
  integer?: boolean;
} & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "min" | "max" | "step" | "type"
>) {
  const [draft, setDraft] = useState(`${value}`);
  const [seen, setSeen] = useState(value);
  // follow changes made from outside, without clobbering what's being typed
  if (value !== seen) {
    setSeen(value);
    if (parse(draft) !== value) setDraft(`${value}`);
  }

  function parse(text: string): number | undefined {
    if (text.trim() === "") return undefined;
    const n = Number(text);
    if (!Number.isFinite(n)) return undefined;
    return integer ? Math.round(n) : n;
  }
  const inRange = (n: number) =>
    (min === undefined || n >= min) && (max === undefined || n <= max);
  const clamp = (n: number) =>
    Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));

  return (
    <input
      {...rest}
      type="number"
      inputMode={integer ? "numeric" : "decimal"}
      min={min}
      max={max}
      step={step}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = parse(e.target.value);
        if (n !== undefined && inRange(n) && n !== value) onChange(n);
      }}
      onBlur={(e) => {
        const n = parse(draft);
        const next = n === undefined ? value : clamp(n);
        setDraft(`${next}`);
        if (next !== value) onChange(next);
        rest.onBlur?.(e);
      }}
    />
  );
}
