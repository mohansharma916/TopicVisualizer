import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Point, Scene, Tone } from "@/lib/scene";
import { bars, count, counters, line, listing, node, readNumber, spot, thousands } from "../kit";

type Place = [number, number];

/** Sixteen texts on a map. The quick search starts at A. */
export const places: Place[] = [[0.2, 9.2], [0.2, 4.5], [1, 0.2], [1.2, 6.6], [1.3, 2.6], [2, 8.6], [2.9, 5.9], [4.2, 2.5], [5.2, 0.6], [5.3, 9.8], [6.1, 7.5], [6.6, 4.5], [8.5, 1.6], [8.7, 7.7], [9.5, 3.4], [10, 5.5]];
const nameOf = (i: number) => String.fromCharCode(65 + i);
const away = (a: Place, b: Place) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const others = places.map((_, i) => i);
const byDistance = (query: Place, list = others) => [...list].sort((a, b) => away(places[a], query) - away(places[b], query));

/** Who knows whom: each text is linked with its three nearest, in both directions. */
export const links = places.map(() => new Set<number>());
places.forEach((place, i) => {
  for (const j of byDistance(place, others.filter((other) => other !== i)).slice(0, 3)) {
    links[i].add(j);
    links[j].add(i);
  }
});

export const nearest = (query: Place) => byDistance(query)[0];

/** The real search in such a graph: go on from the best candidate, and keep the `keep` best texts found. */
export function search(query: Place, keep: number, start = 0) {
  const seen = new Set([start]);
  const path: number[] = [];
  let [candidates, best] = [[start], [start]];
  while (candidates.length) {
    const [here, ...rest] = byDistance(query, candidates);
    candidates = rest;
    if (best.length >= keep && away(places[here], query) > away(places[best.at(-1)!], query)) break;
    path.push(here);
    for (const next of links[here]) {
      if (seen.has(next)) continue;
      seen.add(next);
      if (best.length >= keep && away(places[next], query) >= away(places[best.at(-1)!], query)) continue;
      candidates.push(next);
      best = byDistance(query, [...best, next]).slice(0, keep);
    }
  }
  return { best, path, seen: [...seen] };
}

/** How often the search finds the true nearest text, tried with questions from all over the map. */
export function recall(keep: number) {
  let [right, all] = [0, 0];
  for (let x = 0; x <= 10; x += 0.5) {
    for (let y = 0; y <= 10; y += 0.5) {
      all++;
      if (search([x, y], keep).best[0] === nearest([x, y])) right++;
    }
  }
  return Math.round((100 * right) / all);
}

const at = ([x, y]: Place): Point => spot((x - 5) * 1.9, (y - 5) * 1.6);
type Picture = { query?: Place; seen?: number[]; path?: number[]; found?: number; missed?: number; linked?: boolean; only?: number[]; named?: boolean };

function draw({ query, seen = [], path = [], found, missed, linked = true, only, named = true }: Picture = {}): Scene {
  const tone = (i: number): Tone => (i === found ? "done" : i === missed || i === path.at(-1) ? "active" : path.includes(i) || seen.includes(i) ? "base" : query || only ? "muted" : "base");
  const isStep = (a: number, b: number) => path.some((one, i) => (one === a && path[i + 1] === b) || (one === b && path[i + 1] === a));
  const pairs = only ? only.flatMap((a, i) => only.slice(i + 1).map((b) => [a, b])) : linked ? others.flatMap((a) => [...links[a]].filter((b) => b > a).map((b) => [a, b])) : [];
  return {
    entities: [
      ...places.map((place, i) => node(nameOf(i), at(place), nameOf(i), only?.includes(i) ? "done" : tone(i), tone(i) === "muted" && !only?.includes(i) ? 0.2 : 0.5)),
      ...pairs.map(([a, b]) => line(nameOf(a), nameOf(b), isStep(a, b) || only ? "active" : query ? "muted" : "base")),
      ...(query ? [node("query", at(query), "?", "active", 0.9)] : []),
      ...(query && named ? [{ kind: "pointer" as const, id: "pointer", at: [at(query)[0], at(query)[1], 0.9] as Point, text: "question" }] : []),
    ],
  };
}

const EASY: Place = [7, 9];
const HARD: Place = [2.5, 3.5];
const easy = search(EASY, 1);
const stuck = search(HARD, 1);
const wide = search(HARD, 4);
const names = (list: number[]) => listing(list.map(nameOf));
const LENGTH = 1536;
const HUBS = [0, 2, 10, 14];

const steps: Step[] = [
  {
    title: "Measure every distance?",
    text: `Each text has a place on the map of meanings. To find the nearest ones to a question, measure the distance to all. Here that is ${places.length}. With a million texts of ${thousands(LENGTH)} numbers each, it is 1.5 billion multiplications for one question.`,
    scene: draw({ query: EASY, linked: false, seen: others }),
    counters: counters({ Compared: places.length }),
  },
  {
    title: "Let the texts know their neighbours",
    text: "Before anybody asks, link each text with a few of its nearest neighbours. Here each one looks for three. The result is a net in which you can walk from any text to any other.",
    scene: draw(),
    lines: [0],
  },
  {
    title: "Start somewhere",
    text: `Now a question comes in. Start at a fixed text, here ${nameOf(0)}. Measure only its neighbours, and see who is nearer to the question than ${nameOf(0)} is.`,
    scene: draw({ query: EASY, path: easy.path.slice(0, 1), seen: [0, ...links[0]] }),
    counters: counters({ Compared: 1 + links[0].size }),
    lines: [1, 2],
  },
  {
    title: "Always go to the nearest one",
    text: `Go there, and look at the neighbours of that one. Each step brings you closer: ${names(easy.path)}. It is like asking for the way: nobody knows the whole city, but everybody knows the next corner.`,
    scene: draw({ query: EASY, path: easy.path.slice(0, 3), seen: [0, ...easy.path.slice(0, 3).flatMap((i) => [...links[i]])] }),
    lines: [2, 3],
  },
  {
    title: "Nobody is nearer: stop",
    text: `No neighbour of ${nameOf(easy.best[0])} is nearer than ${nameOf(easy.best[0])} itself. So this is the answer, after ${easy.seen.length} measurements instead of ${places.length}. In a large net the gain is huge: a few thousand instead of a million.`,
    scene: draw({ query: EASY, path: easy.path, seen: easy.seen, found: easy.best[0] }),
    counters: counters({ Compared: easy.seen.length }),
    lines: [4],
  },
  {
    title: "Sometimes it stops too early",
    text: `Another question. The way goes ${names(stuck.path)}, and no neighbour of ${nameOf(stuck.best[0])} is nearer. But ${nameOf(nearest(HARD))} is, and the search never saw it. That is why it is called approximate: quick, and mostly right.`,
    callout: { kind: "watch-out", text: "You get no error. A good text is simply missing." },
    scene: draw({ query: HARD, path: stuck.path, seen: stuck.seen, missed: nearest(HARD) }),
    counters: counters({ Compared: stuck.seen.length }),
    lines: [4],
  },
  {
    title: "Keep more than one candidate",
    text: `So don't follow only the best one. Keep the best four, and go on from each while it may still help. Now ${nameOf(nearest(HARD))} is found, for ${wide.seen.length} measurements instead of ${stuck.seen.length}.`,
    scene: draw({ query: HARD, path: wide.path, seen: wide.seen, found: wide.best[0] }),
    counters: counters({ Compared: wide.seen.length }),
    lines: [2, 3, 4],
  },
  {
    title: "Choose between fast and thorough",
    text: `We asked our map 441 questions. With one candidate, the true nearest text was found in ${recall(1)}% of them, with two in ${recall(2)}%, with four in ${recall(4)}%. This share is called recall. More candidates find more, and take longer.`,
    scene: { entities: bars([1, 2, 4].map((keep) => ({ name: String(keep), value: recall(keep), label: `${recall(keep)}%` }))) },
    counters: counters({ Recall: `${recall(4)}%` }),
  },
  {
    title: "Motorways for the long way",
    text: "In a large net, small steps would take ages. So a few texts also have long links, like motorways with few exits. The search first drives far on those, then takes the small roads. With several such layers, this is HNSW, used by most vector databases.",
    scene: draw({ only: HUBS }),
    lines: [1, 2],
  },
  {
    title: "Do you need it at all?",
    text: "For a few thousand texts, measure them all. That is quick enough, always right, and there is nothing to set up. The net costs memory, and every new text must be linked first.",
    callout: { kind: "cost", text: "Many normal databases can do this too. For PostgreSQL there is pgvector." },
    scene: draw({ query: EASY, linked: false, seen: others, found: easy.best[0] }),
  },
  {
    title: "The whole idea",
    text: "Link each text with its nearest neighbours. For a question, walk from text to text, always closer, and keep a few candidates. You measure a small part of all distances, and now and then you miss one.",
    scene: draw({ query: EASY, path: easy.path, seen: easy.seen, found: easy.best[0] }),
  },
];

export const build: BuildSteps = (values) => {
  const [x, y, keep] = [readNumber(values.x, "To the right", 0, 10), readNumber(values.y, "To the front", 0, 10), readNumber(values.keep, "Candidates", 1, 8)];
  for (const one of [x, y, keep]) if (typeof one === "string") return { error: one };
  const query: Place = [Number(x), Number(y)];
  // A question may land on a text. Then it is moved a little in the picture only.
  const covered = places.some((place) => Math.hypot((place[0] - query[0]) * 1.9, (place[1] - query[1]) * 1.6) < 1.9);
  const shown = covered ? undefined : query;
  const { best, path, seen } = search(query, Number(keep));
  const right = nearest(query);
  // Its name could cover a text, so only the question mark is drawn.
  const start = { query: shown, named: false, path: path.slice(0, 1), seen: [0, ...links[0]] };
  return {
    steps: [
      { title: `Start at ${nameOf(0)}`, text: `Measure ${names([0, ...links[0]])}. The nearest of them comes next.${covered ? " Your question lies almost on a text, so it is not drawn." : " The question mark is your question."}`, scene: draw(start), counters: counters({ Compared: 1 + links[0].size }), lines: [1, 2] },
      { title: best[0] === right ? `Found ${nameOf(right)}, the nearest` : `Found ${nameOf(best[0])}, but ${nameOf(right)} is nearer`, text: `The way was ${names(path)}. It took ${count(seen.length, "measurement")} instead of ${places.length}.${best[0] === right ? "" : " Try it again with more candidates."}`, scene: draw({ query: shown, named: false, path, seen, found: best[0] === right ? right : undefined, missed: best[0] === right ? undefined : right }), counters: counters({ Compared: seen.length }), lines: [2, 3, 4] },
    ],
  };
};

export const python = `import heapq

def search(query, start, neighbours, distance, keep=4):
    """neighbours[i] lists the texts linked with text i."""
    first = (distance(query, start), start)
    seen, candidates, best = {start}, [first], [first]
    while candidates:
        far, here = heapq.heappop(candidates)       # the nearest candidate
        if len(best) == keep and far > best[-1][0]:
            break                                   # nothing better can come
        for text in neighbours[here]:
            if text in seen:
                continue
            seen.add(text)
            found = (distance(query, text), text)
            if len(best) < keep or found < best[-1]:
                heapq.heappush(candidates, found)
                best = sorted(best + [found])[:keep]
    return [text for _, text in best]`;

export const javascript = `// neighbours[i] lists the texts linked with text i.
function search(query, start, neighbours, distance, keep = 4) {
  const entry = (text) => ({ text, far: distance(query, text) });
  const byFar = (a, b) => a.far - b.far;
  const seen = new Set([start]);
  const candidates = [entry(start)];
  let best = [entry(start)];
  while (candidates.length) {
    const here = candidates.sort(byFar).shift(); // the nearest candidate
    if (best.length === keep && here.far > best.at(-1).far) break;
    for (const text of neighbours[here.text]) {
      if (seen.has(text)) continue;
      seen.add(text);
      const found = entry(text);
      if (best.length === keep && found.far >= best.at(-1).far) continue;
      candidates.push(found);
      best = [...best, found].sort(byFar).slice(0, keep);
    }
  }
  return best.map(({ text }) => text);
}`;

const sql = `CREATE EXTENSION vector;
CREATE TABLE texts (id bigserial PRIMARY KEY, body text, place vector(1536));

-- The net. m: links for each text. ef_construction: care while building.
CREATE INDEX ON texts USING hnsw (place vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

SET hnsw.ef_search = 100;    -- candidates to keep. The default is 40.
SELECT body FROM texts ORDER BY place <=> $1 LIMIT 5;`;

export const lesson: Lesson = {
  subject: "ai",
  slug: "vector-search",
  title: "Vector Search",
  seoTitle: "Vector Search and HNSW Explained Visually",
  description:
    "How a vector database finds the nearest of a million texts without looking at them all. Walk through the net, get stuck, and set how thorough it is.",
  intro:
    "Vector search finds the texts whose embeddings are nearest to a question. Instead of measuring every distance, it walks through a net of neighbours and gets closer with each step. That is fast, but it can miss a good text.",
  code: [
    "once: link each text with its neighbours",
    "candidates = [a fixed start]",
    "take the nearest, measure its neighbours",
    "keep the best few as new candidates",
    "stop when no candidate can be nearer",
  ],
  steps,
  input: [
    { name: "x", label: "Question: to the right, 0 to 10", value: "8" },
    { name: "y", label: "To the front, 0 to 10", value: "4" },
    { name: "keep", label: "Candidates to keep, 1 to 8", value: "2" },
  ],
  questions: [
    {
      after: "Nobody is nearer: stop",
      ask: "The search stopped, because no neighbour is nearer. Is the result always the nearest text?",
      options: ["Yes, always", "No, one further away may be nearer", "Only for short texts"],
      answer: 1,
      why: "It only knows the neighbours it has seen. The next step shows how it can go wrong.",
    },
    {
      after: "Motorways for the long way",
      ask: "Your shop has 800 articles. What do you use to find similar ones?",
      options: ["A vector database with HNSW", "Measure all 800 distances", "A larger embedding model"],
      answer: 1,
      why: "That takes about a millisecond and never misses. The net pays off with many more texts.",
    },
  ],
  notes: [
    {
      title: "The search, in code",
      paragraphs: ["This is one layer of HNSW. The SQL shows the same idea in PostgreSQL with pgvector, where you only choose the numbers."],
      code: [
        { language: "Python", source: python },
        { language: "JavaScript", source: javascript },
        { language: "SQL", source: sql },
      ],
    },
    {
      title: "Three numbers to know",
      list: [
        "M: how many links each text gets. More find more, and need more memory.",
        "ef_construction: how carefully the net is built. It makes building slower, not searching.",
        "ef_search: how many candidates to keep. Change this one first, because you can do so at any time.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Never measuring the recall. Compare 100 questions with the full search, and you know it.",
        "Filtering after the search. Of ten texts found, perhaps none is from this customer. Ask how your database filters during the search.",
        "Searching only by meaning. For names and order numbers, search by letters as well.",
      ],
    },
  ],
  keywords: ["vector search", "hnsw", "approximate nearest neighbour", "ann", "vector database", "pgvector", "recall", "ef_search", "similarity search", "index"],
  related: [
    { path: "/ai/embeddings", why: "Where the places on the map come from." },
    { path: "/algorithms/graph-basics", why: "Nets of nodes and links, from the start." },
  ],
};
