"use client";

import { cubicBezier } from "motion";
import { useLayoutEffect, useRef } from "react";
import { runClock } from "@/lib/clock";
import { motionTokens } from "@/lib/motion";

const { duration, ease } = motionTokens.camera;
const eased = cubicBezier(...ease);

/** Splits "1,550 ms" into the number and the words around it. */
const parse = (value: string) => {
  const match = /^(\D*?)([\d,]+(?:\.\d+)?)(.*)$/.exec(value);
  return match && { before: match[1], number: Number(match[2].replaceAll(",", "")), after: match[3] };
};

/** A value that counts to its new number instead of switching to it, if only the number has changed. */
export function Metric({ value }: { value: string }) {
  const element = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);

  useLayoutEffect(() => {
    const [from, to] = [parse(shown.current), parse(value)];
    const show = (text: string) => {
      shown.current = text;
      element.current!.textContent = text;
    };
    const countable = from && to && from.number !== to.number && from.before === to.before && from.after === to.after;
    if (!countable || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      show(value);
      return;
    }
    const decimals = /\.(\d+)/.exec(value)?.[1].length ?? 0;
    const format = (n: number) =>
      to.before + n.toLocaleString("en", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + to.after;
    show(shown.current);
    return runClock(
      duration,
      (time) => show(format(from.number + (to.number - from.number) * eased(time / duration))),
      () => show(value),
    );
  }, [value]);

  return <span ref={element}>{value}</span>;
}
