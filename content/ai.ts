import type { Entity, Tone } from "@/lib/scene";
import { spot } from "./kit";
import type { Place } from "./machines";

/** A large block with a name on it, such as the LLM. It is a program, not a machine, so it has no machine's shape. */
export function big(id: string, place: Place, text: string, { tone, name, height = 1.1 }: { tone?: Tone; name?: string; height?: number } = {}): Entity[] {
  const [x, y] = spot(...place);
  return [
    { kind: "block", id, at: [x - 1, y - 1], size: [2, 2, height], tone, text },
    ...(name ? [{ kind: "label", id: `${id}-name`, at: spot(place[0], place[1] + 3), text: name } satisfies Entity] : []),
  ];
}
