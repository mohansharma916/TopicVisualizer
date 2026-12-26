import { describe, expect, test } from "vitest";
import * as dijkstra from "@/content/algorithms/dijkstra";
import * as basics from "@/content/algorithms/graph-basics";
import * as mst from "@/content/algorithms/minimum-spanning-tree";
import * as topological from "@/content/algorithms/topological-sort";
import * as trie from "@/content/algorithms/trie";
import * as union from "@/content/algorithms/union-find";
import { namesIn, readLinks, ring, web, type Link } from "@/content/kit";
import type { BuildSteps } from "@/lib/lesson";
import { project } from "@/lib/iso";
import { frameScene } from "@/lib/scene";

/** Runs the JavaScript printed in a lesson and returns some of its functions. */
const published = (source: string, names: string) => new Function(`${source}\nreturn { ${names} }`)();

let seed = 31;
const random = (below: number) => (seed = (seed * 16807) % 2147483647) % below;
const pick = <T>(list: readonly T[]) => list[random(list.length)];

/** Different lines between random letters. */
function randomLinks(letters: string, most = 10): Link[] {
  const links = new Map<string, Link>();
  for (let i = 1 + random(most); i > 0; i--) {
    const [from, to] = [pick([...letters]), pick([...letters])];
    if (from !== to) links.set([from, to].sort().join(""), { from, to, cost: 1 + random(20) });
  }
  return links.size ? [...links.values()] : randomLinks(letters, most);
}
const typed = (links: Link[], hasCost: boolean) => links.map(({ from, to, cost }) => `${from}-${to}${hasCost ? ` ${cost}` : ""}`).join(", ");

function stepsOf(build: BuildSteps, input: Record<string, string>) {
  const result = build(input);
  if ("error" in result) throw new Error(result.error);
  for (const step of result.steps) {
    frameScene(step.scene);
    expect(step.text).not.toMatch(/undefined|NaN|Infinity|  /);
  }
  return result.steps;
}

/** The shortest distance between all pairs, found in another way (Floyd-Warshall). */
function distances(names: string[], links: Link[]) {
  const far = Object.fromEntries(names.map((a) => [a, Object.fromEntries(names.map((b) => [b, a === b ? 0 : Infinity]))]));
  for (const { from, to, cost } of links) far[from][to] = far[to][from] = cost!;
  for (const over of names) for (const a of names) for (const b of names) far[a][b] = Math.min(far[a][b], far[a][over] + far[over][b]);
  return far;
}

test("a learner's lines are read, or refused with a reason", () => {
  expect(readLinks("a-b, B - c")).toEqual([{ from: "A", to: "B" }, { from: "B", to: "C" }]);
  expect(readLinks("A-B 4", "cost")).toEqual([{ from: "A", to: "B", cost: 4 }]);
  expect(readLinks("A-B, B-A", "arrow")).toHaveLength(2);
  for (const wrong of ["", "A", "A-A", "A-Z", "A-B 4", "A-B, B-A", "A-B, A-B", Array(11).fill("A-B").join()]) expect(typeof readLinks(wrong), wrong).toBe("string");
  for (const wrong of ["A-B", "A-B 0", "A-B 100", "A-B -3"]) expect(typeof readLinks(wrong, "cost"), wrong).toBe("string");
});

test("on any map, the costs keep clear of each other and of the nodes", () => {
  for (let run = 0; run < 500; run++) {
    const links = randomLinks("ABCDEFGH");
    const places = ring(namesIn(links));
    const { entities } = web({ places, links });
    const costs = entities.flatMap((e) => (e.kind === "label" ? [project(e.at[0], e.at[1])] : []));
    const nodes = Object.values(places).map(([x, y]) => project(x, y));
    costs.forEach((a, i) => {
      for (const b of costs.slice(i + 1)) expect(Math.abs(a.x - b.x) > 24 || Math.abs(a.y - b.y) > 16, `${typed(links, true)}: cost ${i}`).toBe(true);
      for (const b of nodes) expect(Math.abs(a.x - b.x) > 34 || Math.abs(a.y - b.y) > 24, `${typed(links, true)}: cost ${i} on a node`).toBe(true);
    });
  }
});

test("graph basics counts parts and cycles", () => {
  const { makeGraph } = published(basics.javascript, "makeGraph");
  for (let run = 0; run < 200; run++) {
    const links = randomLinks("ABCDEFGH");
    const names = namesIn(links);
    const next = basics.neighbours(names, links);
    const graph = makeGraph(links.map(({ from, to }) => [from, to]));
    for (const name of names) expect([...graph.get(name)].sort()).toEqual([...next[name]].sort());
    const far = distances(names, links);
    const groups = basics.groupsOf(names, links);
    for (const a of names) for (const b of names) expect(groups.some((group) => group.includes(a) && group.includes(b))).toBe(far[a][b] < Infinity);
    // Union-find notices a cycle in its own way: a line whose ends are together already.
    let state = union.alone(names);
    let cycle = false;
    for (const { from, to } of links) {
      const result = union.join(state, from, to);
      state = result.groups;
      if (!result.joined) cycle = true;
    }
    expect(stepsOf(basics.build, { links: typed(links, false) }).at(-1)!.counters).toEqual([{ label: "Parts", value: String(groups.length) }, { label: "Cycle", value: cycle ? "yes" : "no" }]);
  }
});

test("topological sort respects every arrow, and finds every circle", () => {
  const { topologicalSort } = published(topological.javascript, "topologicalSort");
  const isRight = (order: string[], links: Link[]) => links.every(({ from, to }) => order.indexOf(from) < order.indexOf(to));
  expect(isRight(topological.other, [["Plan", "Buy"], ["Plan", "Base"], ["Buy", "Wall"], ["Base", "Wall"], ["Base", "Pipe"], ["Wall", "Roof"]].map(([from, to]) => ({ from, to })))).toBe(true);
  let circles = 0;
  for (let run = 0; run < 300; run++) {
    const links = randomLinks("ABCDE", 14).slice(0, 10);
    const names = namesIn(links);
    const arrows = links.map(({ from, to }) => [from, to]);
    const { order, stuck } = topological.topologicalSort(names, links);
    // A circle exists if some task can be reached from itself.
    const reach = new Set(arrows.map((arrow) => arrow.join("")));
    for (const over of names) for (const a of names) for (const b of names) if (reach.has(a + over) && reach.has(over + b)) reach.add(a + b);
    const hasCircle = names.some((name) => reach.has(name + name));
    expect(stuck.length > 0).toBe(hasCircle);
    const steps = stepsOf(topological.build, { links: typed(links, false) });
    if (hasCircle) {
      circles++;
      expect(() => topologicalSort(names, arrows)).toThrow("circle");
      expect(steps.at(-1)!.title).toBe("It can't be done");
    } else {
      expect(isRight(order, links) && order.length === names.length).toBe(true);
      expect(topologicalSort(names, arrows)).toEqual(order);
    }
  }
  expect(circles).toBeGreaterThan(20);
  expect(circles).toBeLessThan(280);
});

test("Dijkstra finds the fastest way, or none", () => {
  const { fastest } = published(dijkstra.javascript, "fastest");
  for (let run = 0; run < 300; run++) {
    const links = randomLinks("ABCDEFG");
    const names = namesIn(links);
    const far = distances(names, links);
    const [start, target] = [pick(names), pick(names)];
    const graph = Object.fromEntries(names.map((name) => [name, Object.fromEntries(links.flatMap(({ from, to, cost }) => (from === name ? [[to, cost]] : to === name ? [[from, cost]] : [])))]));
    // Without a target it knows every place, and each is settled at its true distance.
    for (const { place, best } of dijkstra.dijkstra(links, start)) expect(best[place]).toBe(far[start][place]);
    const answer = fastest(graph, start, target);
    expect(answer?.time ?? Infinity).toBe(far[start][target]);
    if (answer) expect(dijkstra.costOf(answer.way, links)).toBe(answer.time);
    if (start === target) continue;
    const last = stepsOf(dijkstra.build, { roads: typed(links, true), start, target }).at(-1)!;
    if (answer) expect(last.counters!.at(-1)!.value).toBe(String(answer.time));
    else expect(last.title).toContain("no way");
  }
});

describe("groups", () => {
  test("union-find agrees with walking through the graph", () => {
    const { UnionFind } = published(union.javascript, "UnionFind");
    for (let run = 0; run < 200; run++) {
      const links = randomLinks("ABCDEFGH");
      const names = namesIn(links);
      let state = union.alone(names);
      const own = new UnionFind(names);
      for (const { from, to } of links) {
        const result = union.join(state, from, to);
        expect(own.join(from, to)).toBe(result.joined);
        state = result.groups;
      }
      const groups = basics.groupsOf(names, links);
      expect(union.headsIn(state)).toHaveLength(groups.length);
      for (const a of names) {
        // With the small group below, nobody is further from the head than log2 of the group.
        expect(union.climb(state, a).length - 1).toBeLessThanOrEqual(Math.log2(state.size[union.headOf(state, a)]));
        const short = union.shorten(state, a);
        for (const b of names) {
          const together = groups.some((group) => group.includes(a) && group.includes(b));
          expect(union.headOf(state, a) === union.headOf(state, b)).toBe(together);
          expect(own.head(a) === own.head(b)).toBe(together);
          expect(union.headOf(short, b)).toBe(union.headOf(state, b));
        }
      }
      expect(stepsOf(union.build, { links: typed(links, false) }).at(-1)!.counters![0].value).toBe(String(groups.length));
    }
  });

  test("no other choice of lines connects as much for less than the spanning tree", () => {
    const { cheapestNetwork } = published(mst.javascript, "cheapestNetwork");
    const cost = (links: Link[]) => links.reduce((sum, link) => sum + link.cost!, 0);
    for (let run = 0; run < 60; run++) {
      const links = randomLinks("ABCDEF", 8);
      const names = namesIn(links);
      const parts = basics.groupsOf(names, links).length;
      const { chosen } = mst.kruskal(names, links).at(-1)!;
      const every = Array.from({ length: 2 ** links.length }, (_, which) => links.filter((_, i) => (which >> i) & 1));
      const cheapest = Math.min(...every.filter((some) => basics.groupsOf(names, some).length === parts).map(cost));
      expect(cost(chosen)).toBe(cheapest);
      expect(cost(cheapestNetwork(names, links))).toBe(cheapest);
      expect(stepsOf(mst.build, { links: typed(links, true) }).at(-1)!.title).toContain(` ${cheapest}`);
    }
  });
});

test("a trie holds the words of a list, and finds those that begin alike", () => {
  const { Trie } = published(trie.javascript, "Trie");
  const word = () => Array.from({ length: 1 + random(4) }, () => pick([..."abc"])).join("");
  for (let run = 0; run < 200; run++) {
    const words = [...new Set(Array.from({ length: 1 + random(6) }, word))];
    const [root, own] = [trie.plant(words), new Trie()];
    for (const one of words) own.add(one);
    for (let i = 0; i < 10; i++) {
      const text = word();
      const expected = words.filter((one) => one.startsWith(text)).sort();
      const { at, complete, found } = trie.follow(root, text);
      expect(complete).toBe(expected.length > 0);
      expect(words.some((one) => one.startsWith(found))).toBe(true);
      expect(complete ? trie.wordsBelow(at, text).sort() : []).toEqual(expected);
      expect(own.words(text).sort()).toEqual(expected);
      expect(own.has(text)).toBe(words.includes(text));
      expect(stepsOf(trie.build, { words: words.join(" "), typed: text }).at(-1)!.counters![0].value).toBe(String(expected.length));
    }
  }
  expect(trie.build({ words: "toolong", typed: "t" })).toHaveProperty("error");
});
