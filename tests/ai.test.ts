import { expect, test } from "vitest";
import * as agents from "@/content/ai/ai-agents";
import * as embeddings from "@/content/ai/embeddings";
import * as writer from "@/content/ai/how-an-llm-writes";
import * as graph from "@/content/ai/langgraph";
import * as rag from "@/content/ai/retrieval-augmented-generation";
import * as tokens from "@/content/ai/tokens";
import type { BuildSteps } from "@/lib/lesson";
import { frameScene } from "@/lib/scene";

/** Runs the JavaScript printed in a lesson and returns some of its functions. */
const published = (source: string, names: string) => new Function(`${source}\nreturn { ${names} }`)();

let seed = 47;
const random = (below: number) => (seed = (seed * 16807) % 2147483647) % below;
const pick = <T>(list: readonly T[]) => list[random(list.length)];

function stepsOf(build: BuildSteps, input: Record<string, string>) {
  const result = build(input);
  if ("error" in result) throw new Error(result.error);
  for (const step of result.steps) {
    frameScene(step.scene);
    expect(step.text).not.toMatch(/undefined|NaN|Infinity|  /);
  }
  return result.steps;
}

test("the tokenizer glues the most frequent pair, and loses no letter", () => {
  const word = () => Array.from({ length: 1 + random(6) }, () => pick([..."abc"])).join("");
  for (let run = 0; run < 200; run++) {
    const words = Array.from({ length: 2 + random(8) }, word);
    const merges = tokens.learn(words, 6);
    merges.forEach(({ pair, times }, i) => {
      // Count again from the start: no pair is more frequent when this one is chosen.
      const counts = new Map<string, number>();
      for (const cut of words.map((one) => tokens.cut(one, merges.slice(0, i)))) {
        cut.slice(1).forEach((token, j) => counts.set(`${cut[j]} ${token}`, (counts.get(`${cut[j]} ${token}`) ?? 0) + 1));
      }
      expect(times).toBe(counts.get(pair.join(" ")));
      expect(times).toBe(Math.max(...counts.values()));
      expect(times).toBeGreaterThan(1);
    });
    const fresh = word();
    expect(tokens.cut(fresh, merges).join("")).toBe(fresh);
    if (new Set(words).size <= 6) stepsOf(tokens.build, { words: words.join(" "), word: fresh });
  }
  for (const [pieces, numbers] of [Object.values(tokens.real.sentence), Object.values(tokens.real.alone)]) expect(pieces).toHaveLength(numbers.length);
});

test("the tiny language model follows its text and the temperature", () => {
  const { nextWord, write } = published(writer.javascript, "nextWord, write");
  const words = [...new Set(writer.text.join(" ").split(" "))].filter((word) => word !== ".");
  for (const word of words) {
    const list = writer.chances(word);
    expect(list.reduce((sum, { share }) => sum + share, 0)).toBeCloseTo(1);
    for (const { word: next } of list) expect(writer.text.some((sentence) => ` ${sentence} `.includes(` ${word} ${next} `))).toBe(true);
    for (const temperature of [0, 0.5, 1, 2]) {
      const heated = writer.heated(list, temperature);
      expect(heated.reduce((sum, { share }) => sum + share, 0)).toBeCloseTo(1);
      if (temperature < 1) expect(heated[0].share).toBeGreaterThanOrEqual(list[0].share - 1e-9);
      if (temperature > 1) expect(heated[0].share).toBeLessThanOrEqual(list[0].share + 1e-9);
    }
    expect(nextWord(word, 0)).toBe(list[0].word);
    for (let i = 0; i < 20; i++) expect(list.map((one) => one.word)).toContain(nextWord(word, 1));
    expect(write(word).split(" ").length).toBeLessThanOrEqual(12);
  }
  // Many rolls come out as the shares say.
  const cats = Array.from({ length: 1000 }, (_, i) => writer.pick(writer.chances("the"), (i + 0.5) / 1000)).filter((word) => word === "cat");
  expect(cats).toHaveLength(400);
  for (let dice = 0; dice < 100; dice++) stepsOf(writer.build, { start: pick(words), temperature: pick(["0", "0.7", "1", "5"]), dice: String(dice) });
  for (const temperature of ["6", "-1", "hot", ""]) expect(writer.build({ start: "the", temperature, dice: "1" })).toHaveProperty("error");
  expect(writer.lesson.steps.some(({ text }) => text.includes("The dog sat on the fish."))).toBe(true);
  expect(writer.text).not.toContain("the dog sat on the fish .");
});

test("a search by meaning finds what is nearest, wherever a word is put", () => {
  const { similarity, search } = published(embeddings.javascript, "similarity, search");
  expect(similarity([1, 2], [2, 4])).toBeCloseTo(1);
  expect(similarity([1, 0], [0, 3])).toBeCloseTo(0);
  const places: Record<string, number[]> = { east: [1, 0], north: [0, 1], northeast: [1, 1], ask: [1, 0.2] };
  expect(search("ask", ["north", "east", "northeast"], (text: string) => places[text], 2)).toEqual(["east", "northeast"]);
  for (let size = 0; size <= 10; size++) {
    for (let alive = 0; alive <= 10; alive++) {
      const steps = stepsOf(embeddings.build, { name: "own", size: String(size), alive: String(alive) });
      const closest = Math.min(...embeddings.words.map((word) => Math.hypot(word.size - size, word.alive - alive)));
      expect(steps[1].counters![1].value).toBe(closest.toFixed(1));
    }
  }
});

test("the handbook search finds the right part, or nothing", () => {
  const first = (question: string) => rag.retrieve(question, 2)[0]?.chunk.name;
  expect(first("How many days do I have to return a bike?")).toBe("Returns");
  expect(first("Is the shop open on Saturday?")).toBe("Hours");
  expect(first("How long is a gift card valid?")).toBe("Gifts");
  expect(first("Do you repair bikes?")).toBe("Repairs");
  expect(first("Do you sell skis?")).toBeUndefined();
  for (const question of ["is it?", "bikes", "???", "a".repeat(80)]) stepsOf(rag.build, { question });
});

test("the agent calculates correctly, and the printed loop handles errors and limits", async () => {
  const { runAgent } = published(agents.javascript, "runAgent");
  type Reply = { text: string; tool?: string; args?: unknown };
  for (let run = 0; run < 50; run++) {
    const [a, b, c] = [random(1000), random(1000), random(1000)];
    expect(agents.run([a, b, c]).messages.at(-1)!.text).toBe(`It is ${a * b + c}.`);
    stepsOf(agents.build, { a: String(a), b: String(b), c: String(c) });
    const llm = async (messages: { role: string; content: string }[]): Promise<Reply> => {
      const results = messages.filter(({ role }) => role === "tool");
      if (results.length === 0) return { text: "", tool: "multiply", args: [a, b] };
      return results.length === 1 ? { text: "", tool: "add", args: [Number(results[0].content), c] } : { text: results[1].content };
    };
    const tools = { multiply: ([x, y]: number[]) => x * y, add: ([x, y]: number[]) => x + y };
    expect(await runAgent("?", tools, llm)).toBe(String(a * b + c));
  }
  expect(agents.run([1, 2, 3], 2).finished).toBe(false);
  const stubborn = async () => ({ text: "", tool: "toString", args: {} });
  await expect(runAgent("?", {}, stubborn, 3)).rejects.toThrow("did not finish");
  const reads = async (messages: { content: string }[]) => (messages.length > 1 ? { text: messages.at(-1)!.content } : { text: "", tool: "constructor", args: {} });
  expect(await runAgent("?", {}, reads)).toBe("error: no such tool");
});

test("the graph never sends what is too long or not approved, and always ends", () => {
  for (let limit = 5; limit <= 100; limit++) {
    for (const answer of [true, false]) {
      const events = graph.run(limit, answer);
      expect(events.some(({ node }) => node === "send")).toBe(answer);
      expect(events.find(({ node }) => node === "ask")!.state.words).toBeLessThanOrEqual(limit);
      expect(events.at(-1)!.next).toBe("End");
      expect(stepsOf(graph.build, { limit: String(limit), answer: answer ? "yes" : "no" })).toHaveLength(events.length);
    }
  }
});
