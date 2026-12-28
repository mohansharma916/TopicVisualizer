import type { Block, Entity, Machine, Point, Scene, Tone } from "@/lib/scene";
import { FLAT, line } from "./kit";
import { machine, message, type Place } from "./machines";
import { table, wordRow } from "./security";

export { line, FLAT } from "./kit";
export { leftOf, machine, message, rightOf, type Place } from "./machines";
export { note, table, theatre, wordRow } from "./security";

export type NodeSpec = {
  id: string;
  piece: Machine;
  place: Place;
  name: string;
  tone?: Tone;
  down?: boolean;
  pulse?: boolean;
};

export type LinkSpec = [
  from: string,
  to: string,
  options?: { tone?: Tone; flow?: number; plain?: boolean; dashed?: boolean },
];

/** Builds a dashed tunnel / overlay link between two named hosts. */
export function tunnel(from: string, to: string, tone: Tone = "done", flow?: number): Entity {
  return { kind: "arrow", id: `${from}-${to}`, from, to, plain: true, tone, dashed: true, ...(flow !== undefined ? { flow } : {}) };
}

/** Multi-hop network topology with optional failed nodes, pulsing alerts, and encrypted dashed tunnels. */
export function topology(nodes: NodeSpec[], links: LinkSpec[], props: Entity[] = [], focus?: string[]): Scene {
  return {
    entities: [
      ...nodes.flatMap(({ id, piece, place, name, tone, down, pulse }) =>
        machine(piece, id, place, name, { tone, down }).map((entity, idx) =>
          idx === 0 && pulse && entity.kind === "block" ? { ...entity, pulse: true } : entity,
        ),
      ),
      ...links.map(([from, to, opts]) =>
        opts?.dashed
          ? tunnel(from, to, opts.tone ?? "done", opts.flow)
          : {
              ...line(from, to, opts?.tone),
              ...(opts?.flow !== undefined ? { flow: opts.flow } : {}),
              ...(opts?.plain !== undefined ? { plain: opts.plain } : {}),
            },
      ),
      ...props,
    ],
    ...(focus ? { focus } : {}),
  };
}

/**
 * 3D stepped header encapsulation ladder (e.g. L2 | VXLAN | IP | TCP | TLS | Payload).
 * Steps upward in `z` along `x` so upper layers never occlude lower labels along (1, 1, 1).
 */
export function headerStack(
  id: string,
  [x, y]: Point,
  layers: { label: string; tone?: Tone; height?: number }[],
): Block[] {
  let cursor = x;
  return layers.map(({ label, tone, height }, i) => {
    const width = Math.max(1.25, label.length * 0.24 + 0.55);
    const block: Block = {
      kind: "block",
      id: `${id}-${i}`,
      at: [cursor, y, i * 0.26],
      size: [width, 1.05, height ?? 0.42],
      tone,
      text: label,
    };
    cursor += width + 0.25;
    return block;
  });
}

/** Sliding window / buffer / congestion slot row whose heights visually rise when active or full. */
export function windowSlots(
  id: string,
  [x, y]: Point,
  slots: { text: string; tone?: Tone; height?: number; pulse?: boolean }[],
): Block[] {
  return slots.map(({ text, tone, height, pulse }, i) => ({
    kind: "block",
    id: `${id}-${i}`,
    at: [x + i * 1.35, y],
    size: [1.15, 1.05, height ?? 0.42],
    tone,
    text,
    ...(pulse ? { pulse: true } : {}),
  }));
}

/** Highlighted routing/ARP/NAT/ACL table in foreground (`y` clear of machines behind). */
export function ruleTable(
  id: string,
  origin: Point,
  rows: { id: string; cells: string[]; tone?: Tone; tones?: (Tone | undefined)[] }[],
): Block[] {
  return table(id, origin, rows);
}

/** Places a moving packet block tied to a route with optional flat-drop state. */
export function packetAt(
  id: string,
  host: string,
  from: string,
  place: Place,
  text: string,
  { tone, lost, size = 0.8 }: { tone?: Tone; lost?: boolean; size?: number } = {},
): Block {
  const block = message(id, host, place, { text, from, tone, size });
  return lost ? { ...block, tone: "active", size: [0.85, 0.85, FLAT] } : block;
}
