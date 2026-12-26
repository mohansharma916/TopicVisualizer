import type { Arrow, Block, Entity, Machine, Point, Tone } from "@/lib/scene";
import { line, spot } from "./kit";

/** A place as the learner sees it: units across and down the screen. */
export type Place = [across: number, down: number];

const sizes: Record<Machine, [number, number, number]> = {
  server: [1.3, 1.3, 2],
  database: [1.6, 1.6, 1.4],
  cache: [1.5, 1.5, 0.7],
  balancer: [1.6, 1.6, 0.8],
  phone: [1, 0.18, 1.7],
  router: [1.7, 1.7, 0.5],
  gate: [1.6, 1.6, 0.8],
};

type Options = { tone?: Tone; down?: boolean; height?: number; text?: string; nameBeside?: boolean; /** How busy it is, from 0 to 1. */ load?: number };

/** A machine standing at a place, with its name in front of it, or beside it where machines stand close together. */
export function machine(piece: Machine, id: string, place: Place, name = "", { tone, down, height, text, nameBeside, load }: Options = {}): Entity[] {
  const [x, y] = spot(...place);
  const [w, d, h] = sizes[piece];
  const block: Entity = {
    kind: "block",
    id,
    piece,
    round: piece === "database" || piece === "router",
    at: [x - w / 2, y - d / 2],
    size: [w, d, height ?? h],
    tone: down ? "muted" : tone,
    down,
    text,
  };
  const label: Entity = { kind: "label", id: `${id}-name`, at: nameBeside ? spot(place[0] + 2.9, place[1] - 0.8) : spot(place[0], place[1] + 2.7), text: name };
  const parts: Entity[] = name ? [block, label] : [block];
  if (load !== undefined && !down) {
    const at: Point = nameBeside ? spot(place[0] + 2.9, place[1] + 0.2) : [x, y, (height ?? h) + 0.75];
    parts.push({ kind: "meter", id: `${id}-load`, at, value: Math.min(1, load), text: `${Math.min(100, Math.round(load * 100))}%` });
  }
  return parts;
}

/** A line with steady traffic along it. `flow` is how much: 1 is normal. */
export const traffic = (from: string, to: string, flow = 1): Arrow => ({ ...line(from, to), flow });

type MessageOptions = { text?: string; tone?: Tone; from?: string; size?: number; z?: number };

/** A message resting at a machine. With `from`, a new one travels there from that machine. */
export function message(id: string, host: string, place: Place, { text, tone, from, size = 0.8, z = 0 }: MessageOptions = {}): Block {
  const [x, y] = spot(...place);
  return { kind: "block", id, host, from, at: [x - size / 2, y - size / 2, z], size: [size, size, 0.42], tone, text };
}

/** Places in a line beside a machine: 0 is next to it. */
export const leftOf = ([across, down]: Place, i = 0, step = 1.7): Place => [across - 2.3 - i * step, down + 0.4];
export const rightOf = ([across, down]: Place, i = 0, step = 1.7): Place => [across + 2.3 + i * step, down + 0.4];
