import type { Entity, Tone } from "@/lib/scene";
import { spot } from "./kit";
import type { Place } from "./machines";
import { note } from "./security";

/** A large block with a name on it, such as the LLM. It is a program, not a machine, so it has no machine's shape. */
export function big(id: string, place: Place, text: string, { tone, name, height = 1.1 }: { tone?: Tone; name?: string; height?: number } = {}): Entity[] {
  const [x, y] = spot(...place);
  return [
    { kind: "block", id, at: [x - 1, y - 1], size: [2, 2, height], tone, text },
    ...(name ? [{ kind: "label", id: `${id}-name`, at: spot(place[0], place[1] + 3), text: name } satisfies Entity] : []),
  ];
}

type Said = { text: string; tone?: Tone };

/** A text that goes into the LLM on the left, and the one that comes out on the right. */
export function through(input?: Said, output?: Said, llm?: Tone, name?: string): Entity[] {
  const said = (id: string, across: number, { text, tone }: Said) => note(id, [across, 0], text, { tone });
  return [
    ...big("llm", [0, 0], "LLM", { tone: llm, name }),
    ...(input ? [said("input", -9, input), { kind: "arrow", id: "into", from: "input", to: "llm", tone: "base" } satisfies Entity] : []),
    ...(output ? [said("output", 9, output), { kind: "arrow", id: "out", from: "llm", to: "output", tone: "base" } satisfies Entity] : []),
  ];
}
