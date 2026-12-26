/*
 * Works out voltages and currents in small circuits.
 * shortcut: LEDs and transistors are either fully off or have a fixed voltage across them, which is how
 * they are taught and accurate to about 0.1 V. Use real curves if a lesson ever needs them.
 */

/** Current flows through a part from `a` to `b` when it is positive. */
export type Part =
  /** Pushes current out of `b`, its plus side. `inner` is its own resistance, in ohms. */
  | { kind: "battery"; id: string; a: string; b: string; volts: number; inner?: number }
  | { kind: "resistor"; id: string; a: string; b: string; ohms: number }
  /** Lets current through from `a` to `b` only, and takes `drop` volts for it. */
  | { kind: "led"; id: string; a: string; b: string; drop: number }
  | { kind: "switch"; id: string; a: string; b: string; closed: boolean }
  /** `volts` is what it is charged to right now. */
  | { kind: "capacitor"; id: string; a: string; b: string; farads: number; volts: number }
  /** NPN: a small current from base to emitter lets one up to `gain` times larger flow from collector to emitter. */
  | { kind: "transistor"; id: string; base: string; collector: string; emitter: string; gain: number };

/** Volts at each point, measured from the first battery's minus side, and amps through each part. */
export type Solution = { volts: Record<string, number>; amps: Record<string, number> };

export const BASE_DROP = 0.7;
export const FULL_ON = 0.2; // volts left between collector and emitter

type State = "off" | "on" | "full";
type Row = number[];

/** Solves equations by elimination. Returns null if they contradict each other or say too little. */
function eliminate(rows: Row[]): number[] | null {
  const n = rows.length;
  for (let column = 0; column < n; column++) {
    let best = column;
    for (let r = column + 1; r < n; r++) if (Math.abs(rows[r][column]) > Math.abs(rows[best][column])) best = r;
    if (Math.abs(rows[best][column]) < 1e-13) return null;
    [rows[column], rows[best]] = [rows[best], rows[column]];
    for (let r = 0; r < n; r++) {
      if (r === column) continue;
      const times = rows[r][column] / rows[column][column];
      if (times !== 0) for (let c = column; c <= n; c++) rows[r][c] -= times * rows[column][c];
    }
  }
  return rows.map((row, i) => row[n] / row[i]);
}

const LEAK = 1e-12; // ties points that hang in the air to ground, far too weak to matter

/** Solves the circuit for one guess of which parts let current through. */
function solveFor(parts: Part[], states: Map<string, State>): Solution | null {
  const ground = (parts.find((p) => p.kind === "battery") ?? parts[0]) as Extract<Part, { a: string }>;
  const points = [...new Set(parts.flatMap((p) => (p.kind === "transistor" ? [p.base, p.collector, p.emitter] : [p.a, p.b])))].filter((name) => name !== ground.a);
  // Parts that fix a voltage, each with an unknown current: volts(a) - volts(b) + ohms * current = volts.
  const fixed: { id: string; a: string; b: string; volts: number; ohms?: number }[] = [];
  const linked: { id: string; from: string; to: string; by: string; gain: number }[] = [];
  for (const p of parts) {
    if (p.kind === "battery") fixed.push({ id: p.id, a: p.a, b: p.b, volts: -p.volts, ohms: -(p.inner ?? 0) });
    else if (p.kind === "capacitor") fixed.push({ ...p });
    else if (p.kind === "switch" && p.closed) fixed.push({ id: p.id, a: p.a, b: p.b, volts: 0 });
    else if (p.kind === "led" && states.get(p.id) === "on") fixed.push({ id: p.id, a: p.a, b: p.b, volts: p.drop });
    else if (p.kind === "transistor" && states.get(p.id) !== "off") {
      fixed.push({ id: `${p.id}.base`, a: p.base, b: p.emitter, volts: BASE_DROP });
      if (states.get(p.id) === "full") fixed.push({ id: p.id, a: p.collector, b: p.emitter, volts: FULL_ON });
      else linked.push({ id: p.id, from: p.collector, to: p.emitter, by: `${p.id}.base`, gain: p.gain });
    }
  }
  const size = points.length + fixed.length;
  const rows: Row[] = Array.from({ length: size }, () => Array<number>(size + 1).fill(0));
  const at = (name: string) => points.indexOf(name); // -1 for ground
  const add = (row: number, column: number, value: number) => {
    if (row >= 0 && column >= 0) rows[row][column] += value;
  };
  points.forEach((_, i) => add(i, i, LEAK));
  for (const p of parts) {
    if (p.kind !== "resistor") continue;
    const [a, b] = [at(p.a), at(p.b)];
    for (const [row, column, sign] of [[a, a, 1], [b, b, 1], [a, b, -1], [b, a, -1]]) add(row, column, sign / p.ohms);
  }
  fixed.forEach(({ a, b, volts, ohms = 0 }, i) => {
    const k = points.length + i;
    add(at(a), k, 1);
    add(at(b), k, -1);
    add(k, at(a), 1);
    add(k, at(b), -1);
    add(k, k, ohms);
    rows[k][size] = volts;
  });
  for (const { from, to, by, gain } of linked) {
    const k = points.length + fixed.findIndex(({ id }) => id === by);
    add(at(from), k, gain);
    add(at(to), k, -gain);
  }
  const answer = eliminate(rows);
  if (!answer) return null;

  const volts: Record<string, number> = { [ground.a]: 0 };
  points.forEach((name, i) => (volts[name] = answer[i]));
  const amps: Record<string, number> = {};
  for (const p of parts) amps[p.id] = p.kind === "resistor" ? (volts[p.a] - volts[p.b]) / p.ohms : 0;
  fixed.forEach(({ id }, i) => (amps[id] = answer[points.length + i]));
  for (const { id, by, gain } of linked) amps[id] = amps[by] * gain;
  return { volts, amps };
}

const TINY = 1e-9;

/** Tries every combination of parts being on or off, and returns the one that agrees with itself. */
export function solve(parts: Part[]): Solution {
  const choosing = parts.filter((p) => p.kind === "led" || p.kind === "transistor");
  const options = choosing.map((p): State[] => (p.kind === "led" ? ["off", "on"] : ["off", "on", "full"]));
  const total = options.reduce((n, list) => n * list.length, 1);
  for (let guess = 0; guess < total; guess++) {
    let left = guess;
    const states = new Map(choosing.map((p, i) => {
      const state = options[i][left % options[i].length];
      left = Math.floor(left / options[i].length);
      return [p.id, state];
    }));
    const result = solveFor(parts, states);
    if (!result) continue;
    const { volts, amps } = result;
    const agrees = choosing.every((p) => {
      const state = states.get(p.id);
      if (p.kind === "led") return state === "on" ? amps[p.id] >= -TINY : volts[p.a] - volts[p.b] <= p.drop + TINY;
      if (p.kind !== "transistor") return true;
      const base = amps[`${p.id}.base`] ?? 0;
      const across = volts[p.collector] - volts[p.emitter];
      if (state === "off") return volts[p.base] - volts[p.emitter] <= BASE_DROP + TINY;
      if (state === "on") return base >= -TINY && across >= FULL_ON - TINY;
      return base >= -TINY && amps[p.id] >= -TINY && amps[p.id] <= base * p.gain + TINY;
    });
    if (agrees) return result;
  }
  throw new Error("This circuit has no answer. Is a battery joined to itself without any resistance?");
}

/** Lets time pass, so that capacitors charge and discharge. Returns the parts as they are afterwards. */
export function wait(parts: Part[], seconds: number, steps = 400): Part[] {
  let now = parts;
  const dt = seconds / steps;
  for (let i = 0; i < steps; i++) {
    const move = (from: Part[], amps: Record<string, number>) =>
      now.map((p, n) => (p.kind === "capacitor" ? { ...p, volts: p.volts + (amps[p.id] * dt) / p.farads } : from[n]));
    // Looks half a step ahead, which is far more accurate than using the current at the start.
    const first = solve(now).amps;
    const second = solve(move(now, first)).amps;
    now = move(now, Object.fromEntries(Object.keys(first).map((id) => [id, (first[id] + (second[id] ?? first[id])) / 2])));
  }
  return now;
}
