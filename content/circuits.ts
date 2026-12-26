import type { Solution } from "@/lib/circuit";
import type { ElectronicPart, Entity, Facing, Tone } from "@/lib/scene";

/** Length along the wire, width and height. */
const sizes: Record<ElectronicPart, [number, number, number]> = {
  battery: [2.3, 1.1, 0.9],
  resistor: [1.9, 0.6, 0.55],
  led: [0.9, 0.9, 1],
  lamp: [1.1, 1.1, 1],
  switch: [1.8, 0.8, 0.25],
  capacitor: [1.1, 1.1, 1.6],
  transistor: [1, 1, 0.6],
};
const round = new Set<ElectronicPart>(["led", "lamp", "capacitor"]);

type Options = { facing?: Facing; /** Written below it. */ label?: string; /** Written on it. */ text?: string; glow?: number; down?: boolean; tone?: Tone; length?: number };

/** An electronic part, centred on a place of a wire. */
export function part(piece: ElectronicPart, id: string, [x, y]: [number, number], { facing = "x", label, text, glow, down, tone, length }: Options = {}): Entity[] {
  const [normal, width, height] = sizes[piece];
  const long = length ?? normal;
  const [w, d] = facing.endsWith("x") ? [long, width] : [width, long];
  const below = Math.min(w, d) / 2 + 0.75;
  return [
    { kind: "block", id, piece, facing, round: round.has(piece), at: [x - w / 2, y - d / 2], size: [w, d, height], glow: glow === undefined ? undefined : Math.round(Math.min(1, Math.max(0, glow)) * 100) / 100, down, tone: down ? "muted" : tone, text },
    ...(label ? [{ kind: "label" as const, id: `${id}-name`, at: [x + below, y + below] as [number, number], text: label }] : []),
  ];
}

/** A wire whose dots move with the current. `full` is the current that counts as normal speed. */
export const wire = (id: string, points: [number, number][], amps = 0, full = 0.02): Entity => {
  // Below a thousandth of normal it stands still. Above three times normal, dots would seem to go backwards.
  const flow = Math.abs(amps) < full / 1000 ? 0 : Math.sign(amps) * Math.min(3, Math.max(0.08, Math.abs(amps) / full));
  return { kind: "wire", id, points, flow: Math.round(flow * 100) / 100 };
};

// Spaces before units do not break, so a number never stands alone at the end of a line.
const three = (n: number) => String(Number(n.toPrecision(3)));
export const inVolts = (n: number) => `${Math.abs(n) < 0.005 ? 0 : three(n)}\u00a0V`;
export const inAmps = (n: number) => (Math.abs(n) < 5e-7 ? "0\u00a0mA" : Math.abs(n) >= 1 ? `${three(n)}\u00a0A` : Math.abs(n) < 0.0001 ? `${three(n * 1e6)}\u00a0µA` : `${three(n * 1000)}\u00a0mA`);
export const inOhms = (n: number) => (n >= 1000 ? `${three(n / 1000)}\u00a0kΩ` : `${three(n)}\u00a0Ω`);
export const inWatts = (n: number) => (n < 1 ? `${three(n * 1000)}\u00a0mW` : `${three(n)}\u00a0W`);
export const inSeconds = (n: number) => (n < 1 ? `${three(n * 1000)}\u00a0ms` : `${three(n)}\u00a0s`);

/** Reads a slider. A number outside its range gives a message instead. */
export function readSlider(text: string | undefined, { label, range }: { label: string; range?: { min: number; max: number } }): number | string {
  const n = text?.trim() ? Number(text) : NaN;
  return n >= range!.min && n <= range!.max ? n : `${label} must be from ${range!.min} to ${range!.max}.`;
}

/** How bright something looks at this power, next to the power at which it is fully bright. */
export const brightness = (watts: number, full: number) => Math.min(1, Math.sqrt(Math.max(0, watts) / full));

export const across = ({ volts }: Solution, a: string, b: string) => volts[a] - volts[b];
