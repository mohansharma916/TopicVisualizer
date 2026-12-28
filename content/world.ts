import type { Subject } from "@/lib/lesson";
import type { Block, Entity, Scene, Tone } from "@/lib/scene";
import { big } from "./ai";
import { bucket } from "./aws";
import { part, wire } from "./circuits";
import { line } from "./kit";
import { leftOf, machine, message, type Place } from "./machines";
import { note } from "./security";

/** Half the side of a land. */
const HALF = 4.9;

/** Every land has the same size and place, so all of them are drawn at the same scale. */
const land = (...entities: Entity[]): Scene => ({
  entities: [{ kind: "platform", id: "land", at: [-HALF, -HALF], size: [HALF * 2, HALF * 2] }, ...entities],
});

const numbers = [3, 8, 12, 17, 23, 31];
const bars = (order: number[], tone: (n: number) => Tone = () => "base") =>
  land(
    ...order.map((n, i): Block => ({
      kind: "block",
      id: `n${n}`,
      at: [-3.7 + i * 1.28, -0.5],
      size: [1, 1, 0.5 + numbers.indexOf(n) * 0.34],
      tone: tone(n),
      text: String(n),
    })),
  );
const swapped = (...pair: number[]) => (n: number): Tone => (pair.includes(n) ? "active" : "base");

const servers: Place[] = [[1.2, -4.6], [5.6, 0], [1.2, 4.6]];
/** Requests that have reached a server, and perhaps one more that waits at the balancer. */
const shared = (sent: number, waiting: boolean) =>
  land(
    ...machine("balancer", "balancer", [-4.4, 0]),
    ...servers.flatMap((place, i) => [...machine("server", `s${i}`, place), line("balancer", `s${i}`)]),
    ...servers.slice(0, sent).map((place, i) => message(`r${i}`, `s${i}`, leftOf(place), { tone: "done" })),
    ...(waiting ? [message(`r${sent}`, "balancer", [-6.8, 0.4], { tone: "active" })] : []),
  );

const talk = (...messages: Entity[]) =>
  land(...machine("phone", "phone", [-5.4, -1]), ...machine("router", "router", [-0.4, -1]), ...machine("server", "server", [4.4, -1]), line("phone", "router"), line("router", "server"), ...messages);
const hello = note("syn", [1.8, 2.6], "SYN", { host: "server", from: "phone", tone: "active" });
const answer = note("syn-ack", [-3.8, 2.6], "SYN-ACK", { host: "phone", from: "server", tone: "done" });

const circuit = (closed: boolean) => {
  const amps = closed ? 0.02 : 0;
  return land(
    wire("back", [[0, 2.5], [-3, 2.5], [-3, 0]], amps),
    wire("out", [[-3, 0], [-3, -2.5], [3, -2.5], [3, 0]], amps),
    wire("on", [[3, 0], [3, 2.5], [0, 2.5]], amps),
    ...part("battery", "battery", [-3, 0], { facing: "-y" }),
    ...part("resistor", "resistor", [0, -2.5], { ohms: 470 }),
    ...part("led", "led", [3, 0], { facing: "y", glow: closed ? 0.9 : 0 }),
    ...part("switch", "switch", [0, 2.5], { facing: "-x", glow: closed ? 1 : 0 }),
  );
};

const guarded = (...messages: Entity[]) =>
  land(
    ...machine("phone", "user", [-3.8, -2.4]),
    ...machine("server", "attacker", [-4.6, 2.8], "", { tone: "active" }),
    ...machine("gate", "gate", [0.2, 0]),
    ...machine("database", "data", [5.2, 0]),
    line("user", "gate"),
    line("attacker", "gate"),
    line("gate", "data"),
    ...messages,
  );
const forged = note("forged", [0.2, 3.4], "' OR 1", { host: "gate", from: "attacker", tone: "active" });
const real = note("real", [4.2, 3.2], "id 7", { host: "data", from: "user", tone: "done" });

/** The words so far, and the one the model has just picked. */
const writing = (words: string[], picked?: string) =>
  land(
    ...[...words, ...(picked ? [picked] : [])].map((text, i): Block => ({
      kind: "block",
      id: `word${i}`,
      at: i === words.length ? [-1.2, -1.1] : [-4.5 + i * 1.5, 1.8],
      size: [1.35, 1, 0.4],
      tone: i === words.length ? "active" : "done",
      text,
    })),
    ...big("llm", [2.4, -3.8], "LLM"),
  );
const words = ["the", "cat", "sat", "on"];

/** A photo reaches a bucket, which wakes a function. */
const cloud = (tone: Tone | undefined, ...messages: Entity[]) =>
  land(...machine("phone", "phone", [-4.6, 0.6]), ...bucket("bucket", [-0.4, 0.6]), ...big("lambda", [3.4, 0.6], "Lambda", { tone, height: 0.7 }), line("phone", "bucket"), line("bucket", "lambda"), ...messages);
const photo = (host: string, from: string) => note("photo", host === "bucket" ? [-1.6, 4.4] : [2.4, 4.6], "cat.jpg", { host, from, tone: "active" });
const small = note("small", [-1.6, 4.4], "small.jpg", { host: "bucket", from: "lambda", tone: "done" });

export type Story = { caption: string; /** The last scene is the one a land rests at. */ scenes: Scene[] };

/** What happens on each subject's land on the home page. */
export const world: Record<Subject, Story> = {
  algorithms: {
    caption: "Two swaps, and the row is in order.",
    scenes: [
      bars([17, 8, 31, 3, 23, 12]),
      bars([3, 8, 31, 17, 23, 12], swapped(3, 17)),
      bars([3, 8, 12, 17, 23, 31], swapped(12, 31)),
      bars(numbers, () => "done"),
    ],
  },
  "system-design": {
    caption: "A load balancer shares out requests, so no server gets them all.",
    scenes: [shared(0, true), shared(1, true), shared(2, true), shared(3, false)],
  },
  networking: {
    caption: "A phone and a server greet each other before they send anything else.",
    scenes: [talk(), talk(hello), talk(hello, answer), talk(hello, answer, note("ack", [4.8, 2.6], "ACK", { host: "server", from: "phone", tone: "active" }))],
  },
  electronics: {
    caption: "Close the switch, and current runs all the way round. The LED lights up.",
    scenes: [circuit(false), circuit(true)],
  },
  security: {
    caption: "The gate stops a forged request and lets the real one through.",
    scenes: [guarded(), guarded(forged), guarded(forged, real)],
  },
  ai: {
    caption: "An LLM picks one word, adds it to the text, and starts again.",
    scenes: [writing(words), writing(words, "the"), writing([...words, "the"], "mat"), writing([...words, "the", "mat"])],
  },
  aws: {
    caption: "A photo lands in a bucket. A function wakes up, makes it small, and is gone.",
    scenes: [cloud("muted"), cloud("muted", photo("bucket", "phone")), cloud("active", photo("lambda", "bucket")), cloud("muted", small)],
  },
};
