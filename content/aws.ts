import type { Entity, Tone } from "@/lib/scene";
import { spot } from "./kit";
import type { Place } from "./machines";

/** The place of a point on the floor. Areas lie along the floor's own axes, so what stands in them is easier to place this way. */
export const at = (x: number, y: number): Place => [x - y, x + y];

/** A named piece of ground, such as a zone or a subnet. Its name stands behind it, or in front of its right side. */
export const area = (id: string, [x, y]: [number, number], [width, depth]: [number, number], name: string, side: "behind" | "right" = "behind"): Entity[] => [
  { kind: "platform", id, at: [x, y], size: [width, depth] },
  { kind: "label", id: `${id}-name`, at: side === "behind" ? [x + width / 2, y - 0.9] : [x + width + 1.2, y + depth / 2], text: name },
];

/** A name to the right of a machine. Longer ones stand further away, so that they never cover it. */
export const beside = (id: string, [across, down]: Place, text: string): Entity => ({ kind: "label", id: `${id}-name`, at: spot(across + 1.5 + text.length * 0.145, down), text });

/** An S3 bucket: a plain round block, because it is neither a machine nor a database. */
export function bucket(id: string, place: Place, name?: string, tone?: Tone): Entity[] {
  const [x, y] = spot(...place);
  return [
    { kind: "block", id, round: true, at: [x - 0.95, y - 0.95], size: [1.9, 1.9, 1.2], tone, text: "S3" },
    ...(name ? [{ kind: "label", id: `${id}-name`, at: spot(place[0], place[1] + 2.9), text: name } satisfies Entity] : []),
  ];
}
