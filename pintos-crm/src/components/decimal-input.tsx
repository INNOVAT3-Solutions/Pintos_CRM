"use client";

import { useEffect, useState, type InputHTMLAttributes } from "react";

const parse = (s: string) => {
  const n = Number(s.replace(/[,$\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

/** Zero shows as empty (with a "0" placeholder), so typing doesn't land in front of a "0". */
const show = (n: number) => (n ? String(n) : "");

/**
 * A number field that keeps what's being typed ("0.", "8,000.7") instead of
 * snapping it to a number on every key, so decimals like 0.10 or 8,000.75 can be entered.
 */
export function DecimalInput({
  value,
  onValue,
  placeholder = "0",
  ...rest
}: { value: number; onValue: (n: number) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "inputMode">) {
  const [text, setText] = useState(() => show(value));
  // Changed from outside (e.g. a measurement filled it in): show the new number.
  useEffect(() => {
    setText((t) => (parse(t) === value ? t : show(value)));
  }, [value]);
  return (
    <input
      {...rest}
      placeholder={placeholder}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d.,]/g, "");
        setText(t);
        onValue(parse(t));
      }}
      onBlur={(e) => {
        // Keep what they typed ("0.10", "8,000.75"); only tidy a dangling "5." or junk.
        if (!/^\d[\d,]*(\.\d+)?$|^\.\d+$/.test(text)) setText(show(parse(text)));
        rest.onBlur?.(e);
      }}
    />
  );
}
