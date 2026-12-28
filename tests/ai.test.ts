import { expect, test } from "vitest";
import * as agents from "@/content/ai/ai-agents";
import * as attention from "@/content/ai/attention";
import * as memory from "@/content/ai/agent-memory";
import { chunkWords } from "@/content/ai/chunking-for-rag";
import * as context from "@/content/ai/context-window";
import { remainingNoisePct } from "@/content/ai/diffusion-models";
import * as embeddings from "@/content/ai/embeddings";
import * as tuning from "@/content/ai/fine-tuning";
import { redactPii } from "@/content/ai/guardrails-and-pii";
import { verifyCitations } from "@/content/ai/hallucinations-and-grounding";
import * as learning from "@/content/ai/how-a-model-learns";
import * as writer from "@/content/ai/how-an-llm-writes";
import { approvalRule } from "@/content/ai/human-in-the-loop";
import { rrfScore } from "@/content/ai/hybrid-search-and-reranking";
import { kvCacheMb, workWithCache, workWithoutCache } from "@/content/ai/kv-cache";
import * as graph from "@/content/ai/langgraph";
import { judgePairScore } from "@/content/ai/llm-as-a-judge";
import { fullLayerParams, loraLayerParams } from "@/content/ai/lora-fine-tuning";
import { activeExpertBillions } from "@/content/ai/mixture-of-experts";
import * as mcp from "@/content/ai/model-context-protocol";
import { routingStats } from "@/content/ai/model-routing";
import { patchCount, totalPromptTokens } from "@/content/ai/multimodal-models";
import * as network from "@/content/ai/neural-networks";
import * as injection from "@/content/ai/prompt-injection";
import { modelMemoryGb, quantizeWeight } from "@/content/ai/quantization";
import { reasoningAccuracy } from "@/content/ai/reasoning-models";
import * as rag from "@/content/ai/retrieval-augmented-generation";
import { preferenceOdds } from "@/content/ai/rlhf-and-dpo";
import { candidates as samplingCandidates, filterCandidates } from "@/content/ai/sampling-top-k-top-p";
import { semanticCacheStats } from "@/content/ai/semantic-caching";
import * as team from "@/content/ai/several-agents";
import { expectedAcceptedPerPass } from "@/content/ai/speculative-decoding";
import * as form from "@/content/ai/structured-output";
import * as evals from "@/content/ai/testing-ai-answers";
import * as tokens from "@/content/ai/tokens";
import * as big from "@/content/ai/training-an-llm";
import * as vectors from "@/content/ai/vector-search";
import * as prompts from "@/content/ai/writing-prompts";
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

test("the small network is on for exactly one switch, and one neuron never is", () => {
  const { lamp } = published(network.javascript, "lamp");
  for (const [a, b] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
    expect(network.network(a, b).lamp).toBe(a === b ? 0 : 1);
    expect(lamp(a, b)).toBe(a === b ? 0 : 1);
    for (let weight = 0; weight <= 9; weight++) {
      const [, last] = stepsOf(network.build, { a: String(a), b: String(b), weight: String(weight) });
      expect(last.title).toBe(network.network(a, b, weight).lamp > 0 ? "The lamp is on" : "The lamp is off");
      expect(last.text.includes("too small")).toBe(a + b === 2 && weight < 2);
    }
  }
  for (let run = 0; run < 2000; run++) {
    const [first, second, start] = [random(21) - 10, random(21) - 10, random(21) - 10];
    const isOn = (a: number, b: number) => a * first + b * second + start > 0;
    expect(!isOn(0, 0) && isOn(0, 1) && isOn(1, 0) && !isOn(1, 1)).toBe(false);
  }
});

test("the model walks down its valley, and only large steps climb out", () => {
  const { learn } = published(learning.javascript, "learn");
  for (let start = 0; start <= 5; start++) {
    // The slope is what the loss really does when the weight grows a little.
    expect(learning.slope(start)).toBeCloseTo((learning.loss(start + 1e-5) - learning.loss(start - 1e-5)) / 2e-5, 4);
    for (let percent = 1; percent <= 20; percent++) {
      const weights = learning.learn(start, percent / 100, 5);
      expect(learn(learning.rides, start, percent / 100, 5)).toBeCloseTo(weights[5], 9);
      const grows = learning.loss(weights[5]) > learning.loss(start);
      expect(grows).toBe(start !== 3 && percent > 14);
      const steps = stepsOf(learning.build, { start: String(start), rate: String(percent) });
      expect(steps[2].text.includes("The loss grew")).toBe(grows);
    }
  }
});

test("attention gives shares of 100% and tells the banks apart", () => {
  const { attention: attend } = published(attention.javascript, "attention");
  const meanings: Record<string, number[]> = { swam: [3, 0], boat: [2, 0], cash: [0, 3], work: [0, 2], we: [0, 0], the: [0, 0] };
  for (let run = 0; run < 200; run++) {
    const words = [...Array.from({ length: 1 + random(7) }, () => pick(Object.keys(meanings))), "bank"];
    const { shares, mixed } = attention.attend(words);
    expect(shares.reduce((a, b) => a + b)).toBeCloseTo(1);
    const lists = words.map((word) => meanings[word] ?? [1, 1]);
    attend([1, 1], lists, lists).forEach((value: number, i: number) => expect(value).toBeCloseTo(mixed[i]));
    stepsOf(attention.build, { words: words.slice(0, -1).join(" ") });
  }
  const [wet, rich] = ["we swam to the bank", "we paid at the bank"].map((text) => attention.attend(text.split(" ")).mixed);
  expect(wet[0]).toBeGreaterThan(wet[1]);
  expect(rich[1]).toBeGreaterThan(rich[0]);
  let looks = 0;
  for (let word = 0; word < 100; word++) for (let other = 0; other <= word; other++) looks++;
  expect(attention.looks(100)).toBe(looks);
});

test("the window holds the rules and the longest run of newest messages that fits", () => {
  for (let run = 0; run < 500; run++) {
    const sizes = Array.from({ length: 2 + random(7) }, () => random(100));
    const [limit, answer] = [10 + random(400), random(100)];
    const room = limit - answer - sizes[0];
    const kept = context.fit(sizes, limit, answer);
    // Try every length from the longest down.
    const longest = sizes.slice(1).map((_, i) => sizes.slice(i + 1)).concat([[]]).find((run) => run.reduce((a, b) => a + b, 0) <= room);
    expect(kept?.slice(1).map((i) => sizes[i])).toEqual(room < 0 ? undefined : longest);
    stepsOf(context.build, { sizes: sizes.join(" "), limit: String(limit), answer: String(answer) });
  }
});

test("one common plug needs apps plus tools, and only all three powers leak", () => {
  for (let apps = 1; apps <= 6; apps++) {
    for (let tools = 1; tools <= 6; tools++) {
      const lines = stepsOf(mcp.build, { apps: String(apps), tools: String(tools) }).map(({ scene }) => scene.entities.filter(({ kind }) => kind === "arrow").length);
      expect(lines).toEqual([mcp.cables(apps, tools).without, mcp.cables(apps, tools).with]);
    }
  }
  const answers = ["yes", "no"];
  const titles = answers.flatMap((data) => answers.flatMap((strangers) => answers.map((out) => stepsOf(injection.build, { data, strangers, out })[1].title)));
  expect(titles.filter((title) => title === "Your data can be stolen")).toHaveLength(1);
  expect(titles[0]).toBe("Your data can be stolen");
});

test("the walk through the net finds more with more candidates, and all of it with enough", () => {
  const { search } = published(vectors.javascript, "search");
  const distance = (query: number[], text: number) => Math.hypot(query[0] - vectors.places[text][0], query[1] - vectors.places[text][1]);
  const neighbours = vectors.links.map((one) => [...one]);
  for (let run = 0; run < 300; run++) {
    const query: [number, number] = [random(11), random(11)];
    const keep = 1 + random(8);
    const { best, path, seen } = vectors.search(query, keep);
    expect(search(query, 0, neighbours, distance, keep)).toEqual(best);
    // Every step of the way goes along a link from a text visited before.
    path.slice(1).forEach((here, i) => expect(path.slice(0, i + 1).some((from) => vectors.links[from].has(here))).toBe(true));
    expect(seen).toEqual(expect.arrayContaining(best));
    expect(vectors.search(query, vectors.places.length).best[0]).toBe(vectors.nearest(query));
    const wrong = best[0] !== vectors.nearest(query);
    expect(stepsOf(vectors.build, { x: String(query[0]), y: String(query[1]), keep: String(keep) })[1].title.includes("but")).toBe(wrong);
  }
  expect([1, 2, 4].map(vectors.recall)).toEqual([47, 85, 100]);
});

test("training, thin tables and open questions are counted correctly", () => {
  expect(big.exercises("a b c")).toEqual([{ start: "a", next: "b" }, { start: "a b", next: "c" }]);
  const one = big.training(7e10, 1.5e13, 1000);
  expect(big.training(7e10, 1.5e13, 2000).days).toBeCloseTo(one.days / 2);
  for (const cards of [1, 24, 500_000]) stepsOf(big.build, { weights: "70", tokens: "15", cards: String(cards) });

  expect(tuning.spread([1, 2], [3, 0])).toEqual([[3, 0], [6, 0]]);
  for (const [side, rank] of [[2, 1], [100, 49], [100, 50], [4096, 16]]) {
    // Count the numbers in tables of this size, and see when it no longer pays.
    const thin = rank * (Array(side).length + Array(side).length);
    expect(tuning.sizes(side, rank)).toEqual({ full: side * side, small: thin });
    expect(stepsOf(tuning.build, { side: String(side), rank: String(rank) })[1].title.includes("saves nothing")).toBe(thin >= side * side);
  }

  expect(prompts.ways({ task: "write" })).toBe(243);
  expect(prompts.ways({ task: "write", reader: "Ana", facts: "none", length: "short", form: "mail", example: "this" })).toBe(1);
});

test("what doesn't fit the form gets no chance, and the reply can be read", () => {
  const { allow } = published(form.javascript, "allow");
  form.written.forEach((token, place) => {
    const list = form.allow(place);
    expect(list.reduce((sum, { now }) => sum + now, 0)).toBe(100);
    const fits = (one: string) => list.some((entry) => entry.token === one && entry.now > 0);
    const shares = allow(Object.fromEntries(list.map((entry) => [entry.token, entry.chance])), fits);
    for (const { token: one, now } of list) expect(Math.round(100 * (shares[one] ?? 0))).toBe(now);
    expect(fits(token)).toBe(true);
  });
  expect(JSON.parse(form.written.join(""))).toEqual({ item: "bike", count: 2 });
  expect(form.problem(form.written.join(""))).toBeUndefined();
  for (const wrong of ["Sure!", "[]", "null", "2", '{"item": "bike"}', '{"item": 2, "count": 2}', '{"item": "bike", "count": "two"}', '{"item": "bike", "count": 2.5}', '{"item": "bike", "count": 2, "x": 1}']) {
    expect(form.problem(wrong)).toBeDefined();
    expect(stepsOf(form.build, { reply: wrong })[1].title).toBe("It does not fit");
  }
  expect(stepsOf(form.build, { reply: '{"count": 1, "item": ""}' })[1].title).toBe("It fits");
});

test("a team is only faster when there is enough to share", () => {
  for (let topics = 1; topics <= 20; topics++) {
    for (const minutes of [1, 2, 3, 30]) {
      const { alone, team: together } = team.compare(topics, minutes);
      expect(alone.window).toBeGreaterThan(together.window);
      expect(stepsOf(team.build, { topics: String(topics), minutes: String(minutes) })[1].text.includes("It is faster")).toBe(together.minutes < alone.minutes);
    }
    expect(team.compare(1, topics).team.minutes).toBeGreaterThan(topics);
  }
});

test("a note replaces the old one, and only notes that fit are found", () => {
  const notes = memory.save([{ name: "city", text: "lives in Bern" }, { name: "bike", text: "has a red bike" }], { name: "city", text: "lives in Oslo" });
  expect(notes.map(({ text }) => text)).toEqual(["lives in Oslo", "has a red bike"]);
  expect(memory.recall(notes, "Is my BIKE ready?").map(({ name }) => name)).toEqual(["bike"]);
  expect(memory.recall(notes, "red bikes in Oslo?", 1).map(({ name }) => name)).toEqual(["bike"]);
  expect(memory.recall(notes, "Is it in the shop?")).toEqual([]);
  expect(stepsOf(memory.build, { fact: "allergic to nuts", message: "Anything with a nut?" })[1].text).toContain("allergic to nuts");
  expect(stepsOf(memory.build, { fact: "allergic to nuts", message: "hello" })[1].title).toBe("No note fits");
});

test("the likely range holds exactly the shares that fit the result", () => {
  for (const [right, total] of [[0, 1], [1, 1], [8, 10], [17, 20], [800, 1000], [0, 10_000]]) {
    // Wilson's range: all true shares that lie within 1.96 standard errors of the result.
    const inside = Array.from({ length: 10_001 }, (_, i) => i / 10_000).filter((p) => Math.abs(right / total - p) <= 1.96 * Math.sqrt((p * (1 - p)) / total) + 1e-9);
    const [low, high] = evals.range(right, total);
    expect(Math.abs(low - 100 * inside[0])).toBeLessThan(0.52);
    expect(Math.abs(high - 100 * inside.at(-1)!)).toBeLessThan(0.52);
    stepsOf(evals.build, { right: String(right), total: String(total) });
  }
  expect([evals.score("first"), evals.score("second")]).toEqual([3, 5]);
  expect("error" in evals.build({ right: "11", total: "10" })).toBe(true);
});

test("inference and sampling models: top-k/top-p, kv cache, quantization, moe, reasoning, speculative decoding", () => {
  const { kept, dropped } = filterCandidates(samplingCandidates, 4, 0.8);
  expect(kept.reduce((s, c) => s + c.prob, 0)).toBeCloseTo(1);
  expect(kept).toHaveLength(3);
  expect(dropped).toEqual(["water", "soup", "lava"]);

  expect(workWithoutCache(100)).toBe(5050);
  expect(workWithCache(100)).toBe(100);
  expect(kvCacheMb(1000, 32)).toBe(16);

  expect(modelMemoryGb(70, 16)).toBe(140);
  expect(modelMemoryGb(70, 4)).toBe(35);
  expect(quantizeWeight(0.314, 4).error).toBeLessThan(0.1);

  expect(activeExpertBillions(64, 8, 2)).toBe(16);
  expect(reasoningAccuracy(4)).toBe(95);
  expect(expectedAcceptedPerPass(4, 0.8)).toBeGreaterThan(3);
});

test("training, multimodal, production RAG, safety and eval models", () => {
  expect(preferenceOdds(4, 100)).toEqual({ chosen: 82, rejected: 18 });
  expect(loraLayerParams(4096, 16)).toBeLessThan(fullLayerParams(4096) * 0.01);
  expect(patchCount(8)).toBe(64);
  expect(totalPromptTokens(8, 12)).toBe(76);
  expect(remainingNoisePct(10, 20)).toBe(50);

  expect(chunkWords(["a", "b", "c", "d", "e", "f"], 4, 2)).toHaveLength(2);
  expect(rrfScore(1, 12)).toBeGreaterThan(rrfScore(null, 12));
  expect(semanticCacheStats(50, 1200, 10)).toEqual({ avgMs: 605, savedPct: 50 });
  expect(routingStats(70).savingsPct).toBeGreaterThan(60);

  expect(redactPii("email ann@acme.com key sk-abc12345")).toEqual({
    safe: "email [EMAIL] key [SECRET]",
    maskedCount: 2,
  });
  expect(approvalRule("read", 500)).toBe("auto");
  expect(approvalRule("refund", 120)).toBe("pause");
  expect(approvalRule("delete", 0)).toBe("pause");

  expect(verifyCitations(["30 days"], "Returns accepted within 30 days.").grounded).toBe(true);
  expect(verifyCitations(["60 days"], "Returns accepted within 30 days.").grounded).toBe(false);
  expect(judgePairScore("A", "B")).toEqual({ consistent: false, verdict: "tie" });
  expect(judgePairScore("A", "A")).toEqual({ consistent: true, verdict: "A" });
});
