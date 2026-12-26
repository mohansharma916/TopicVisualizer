import type { Block, Entity, Machine, Point, Scene, Tone } from "@/lib/scene";
import { line, spot } from "./kit";
import { machine, type Place } from "./machines";

const widthOf = (text: string) => Math.max(1, text.length * 0.25 + 0.5);

/** A block wide enough for the words on it. With `host`, a message that travels. */
export function note(id: string, place: Place, text: string, { tone, host, from, height = 0.35 }: { tone?: Tone; host?: string; from?: string; height?: number } = {}): Block {
  const [x, y] = spot(...place);
  const w = widthOf(text);
  return { kind: "block", id, at: [x - w / 2, y - 0.5], size: [w, 1, height], tone, text, host, from };
}

type Cell = { text: string; tone?: Tone };

/** Blocks in a row from upper left to lower right, such as the words of a command. */
export function wordRow(id: string, [x, y]: Point, cells: Cell[], widths = cells.map(({ text }) => widthOf(text)), height = 0.35): Block[] {
  let at = x;
  return cells.map(({ text, tone }, i) => {
    const block: Block = { kind: "block", id: `${id}-${i}`, at: [at, y], size: [widths[i], 1, height], tone, text };
    at += widths[i] + 0.2;
    return block;
  });
}

/** A table: one row of blocks for each record, with the columns lined up. */
export function table(id: string, [x, y]: Point, rows: { id: string; cells: string[]; tone?: Tone; tones?: (Tone | undefined)[] }[]): Block[] {
  const widths = rows[0].cells.map((_, column) => Math.max(...rows.map(({ cells }) => widthOf(cells[column]))));
  return rows.flatMap((row, i) =>
    wordRow(`${id}-${row.id}`, [x, y + i * 1.25], row.cells.map((text, column) => ({ text, tone: row.tones?.[column] ?? row.tone })), widths),
  );
}

type Actor = { piece: Machine; place: Place; name: string; /** Belongs to the attacker, and is red in every picture. */ bad?: boolean };
type Picture<Id extends string> = { green?: Id[]; /** Taken over by the attacker, only in this picture. */ red?: Id[]; without?: Id[]; names?: Partial<Record<Id, string>>; props?: Entity[] };

/** The machines of a lesson and the lines between them. Returns a function that draws them with whatever else a step shows. */
export function theatre<Id extends string>(cast: Record<Id, Actor>, lines: [Id, Id][]) {
  const ids = Object.keys(cast) as Id[];
  return ({ green = [], red = [], without = [], names = {}, props = [] }: Picture<Id> = {}): Scene => ({
    entities: [
      ...ids
        .filter((id) => !without.includes(id))
        .flatMap((id) => {
          const { piece, place, name, bad } = cast[id];
          return machine(piece, id, place, names[id] ?? name, { tone: bad || red.includes(id) ? "active" : green.includes(id) ? "done" : undefined });
        }),
      ...lines.filter((ends) => !ends.some((id) => without.includes(id))).map(([a, b]) => line(a, b)),
      ...props,
    ],
  });
}
