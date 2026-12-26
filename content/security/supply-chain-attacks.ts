import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, line, listing } from "../kit";
import type { Place } from "../machines";
import { note } from "../security";

/** Which package uses which. */
export const uses: Record<string, string[]> = {
  shop: ["login", "dates", "images"],
  login: ["hash", "text"],
  dates: ["text"],
  images: ["zip", "colour"],
  hash: [],
  text: [],
  zip: [],
  colour: [],
};
const places: Record<string, Place> = {
  shop: [0, 0],
  login: [-7, 5.4],
  dates: [0, 5.4],
  images: [7, 5.4],
  hash: [-10, 11],
  text: [-3.4, 11],
  zip: [3.8, 11],
  colour: [10.4, 11],
};

/** Everything that comes along with a package, itself not counted. */
export function below(name: string): string[] {
  return [...new Set(uses[name].flatMap((part) => [part, ...below(part)]))];
}
/** Everything that a package gets into, itself not counted. */
export const above = (name: string) => Object.keys(uses).filter((other) => below(other).includes(name));

/** Contents of a file and the start of their SHA-256 fingerprint. The tests calculate them again. */
export const fingerprints: Record<string, string> = { "zip 1.4: unpack the file": "0a8ffef8", "zip 1.4: unpack the file, send the keys": "192bc56d" };
const [GOOD, BAD] = Object.values(fingerprints);

type Picture = { bad?: string[]; good?: string[]; faded?: string[]; without?: string[]; names?: Record<string, string>; props?: Entity[] };

function draw({ bad = [], good = [], faded = [], without = [], names = {}, props = [] }: Picture = {}): Scene {
  const shown = Object.keys(uses).filter((name) => !without.includes(name));
  const tone = (name: string): Tone | undefined => (bad.includes(name) ? "active" : good.includes(name) ? "done" : faded.includes(name) ? "muted" : undefined);
  return {
    entities: [
      ...shown.map((name) => note(name, places[name], names[name] ?? name, { tone: tone(name), height: name === "shop" ? 0.9 : 0.5 })),
      ...shown.flatMap((name) => uses[name].filter((part) => shown.includes(part)).map((part) => line(name, part, bad.includes(name) && bad.includes(part) ? "active" : "base"))),
      ...props,
    ],
  };
}

const all = below("shop");
const spoiled = ["zip", ...above("zip")];
const beside = (id: string, text: string, tone: Tone) => note(id, [3.8, 15.4], text, { tone });

const steps: Step[] = [
  {
    title: "You did not write most of it",
    text: `You build a shop. For the login, the dates and the pictures you take ready-made packages, as everybody does. That is ${uses.shop.length} packages. But they use others in turn, and in the end there are ${all.length}. In real projects, it is often hundreds.`,
    scene: draw({ good: ["shop"] }),
    counters: counters({ "You chose": uses.shop.length, "You got": all.length }),
    lines: [0],
  },
  {
    title: "They can do what you can do",
    text: "A package is not in a cage. Its lines run inside your program, with all its rights. The one that only picks colours can also read your files, your passwords for the database, and your customers.",
    callout: { kind: "watch-out", text: "Many run a script already while they are being installed, on your own computer." },
    scene: draw({ good: ["shop"], bad: ["colour"] }),
  },
  {
    title: "One far below goes bad",
    text: `Somebody steals the login of the person who looks after zip, and publishes a new version. It still unpacks files. It also sends every key it finds to the attacker. Now ${listing(above("zip").reverse())} are affected too.`,
    scene: draw({ bad: spoiled, names: { zip: "zip 1.5" } }),
    counters: counters({ "Packages attacked": 1, "Parts affected": spoiled.length }),
  },
  {
    title: "This has happened",
    text: "In 2024, somebody who had helped with a small tool called xz for years hid a back door in it. It almost reached Linux servers all over the world. An engineer found it because a login took half a second longer than usual.",
    callout: { kind: "idea", text: "One attack, and everybody who uses the package is hit. That is why it is worth years of work." },
    scene: draw({ bad: spoiled, names: { zip: "zip 1.5" } }),
  },
  {
    title: "It comes in by itself",
    text: "Your project says: zip 1, the newest there is. So the next time anybody builds the shop, the bad version is fetched. Nobody decided this. Nobody even noticed that something was new.",
    scene: draw({ bad: spoiled, names: { zip: "zip 1.5" }, props: [beside("wish", "wanted: zip 1, newest", "active")] }),
    counters: counters({ "Yesterday's build": "zip 1.4", "Today's build": "zip 1.5" }),
    lines: [0],
  },
  {
    title: "Write down exactly what you use",
    text: "A lock file lists every package, also those far below, with its exact version. Builds take what the list says, and nothing newer. The bad 1.5 is out there, but it stays outside until you decide.",
    callout: { kind: "idea", text: "New versions come in as a change that somebody looks at, never on their own." },
    scene: draw({ good: Object.keys(uses), names: { zip: "zip 1.4" }, props: [beside("wish", "locked: zip 1.4", "done")] }),
    counters: counters({ "Packages in the list": all.length }),
    lines: [1, 2],
  },
  {
    title: "Same name, other content",
    text: `What if somebody replaces the file of 1.4 itself? The list also holds a fingerprint of every file. For the real one it starts with ${GOOD}, for the changed one with ${BAD}. They differ, so the installation stops.`,
    scene: draw({ names: { zip: "zip 1.4" }, bad: ["zip"], props: [beside("wish", `expected ${GOOD}`, "done")] }),
    counters: counters({ Expected: GOOD, Found: BAD }),
    lines: [3, 4],
  },
  {
    title: "A name that looks right",
    text: "You are in a hurry, and type imagse instead of images. Somebody expected that. A package with this name exists, does the same job, and a little more. Your lock file will protect it faithfully.",
    callout: { kind: "watch-out", text: "Copy names from the project's own page. A helper program that suggests a name may have made it up." },
    scene: draw({ names: { images: "imagse" }, bad: ["images", "shop"] }),
  },
  {
    title: "The safest one is the one you leave out",
    text: "colour does something that you could write in five lines. Without it, there is one less person you have to trust. Before you add a package, ask: who looks after it, how many others does it bring, and do I need it?",
    scene: draw({ without: ["colour"], good: ["shop"] }),
    counters: counters({ "Packages before": all.length, "Packages now": all.length - 1 }),
  },
  {
    title: "Do not stand still, either",
    text: "Never updating is no answer. Honest packages have holes too, and once they are known, everybody can use them. So let a tool compare your list with the known holes every day, and bring in those repairs quickly.",
    callout: { kind: "cost", text: "Other new versions can wait a week. Many bad ones are found within days." },
    scene: draw({ good: Object.keys(uses).filter((name) => name !== "text"), bad: ["text"], names: { text: "text: known hole" } }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "Your program is only as safe as everything that it is built from. Use few packages, lock their versions and fingerprints, look at every change, and know your list, so that you can act when one goes bad.",
    scene: draw({ good: Object.keys(uses) }),
  },
];

/** The learner chooses which package goes bad. */
export const build: BuildSteps = (values) => {
  const name = values.name.trim().toLowerCase();
  if (!all.includes(name)) return { error: `Choose one of these: ${all.join(", ")}` };
  const hit = above(name);
  const direct = Object.keys(uses).filter((other) => uses[other].includes(name));
  return {
    steps: [
      {
        title: `${name} goes bad`,
        text: `Somebody publishes a bad version of ${name}. ${direct.length === 1 ? "Only one uses" : `${direct.length} use`} it directly: ${listing(direct)}.`,
        scene: draw({ bad: [name] }),
        counters: counters({ Affected: 1 }),
      },
      {
        title: "How far it reaches",
        text: `Everything that uses it is affected, and everything that uses those: ${listing(hit)}. ${name === "text" ? "Two ways lead up from text, so leaving out one of them would not be enough. " : ""}Whichever package you choose, it always ends at the shop.`,
        scene: draw({ bad: [name, ...hit] }),
        counters: counters({ Affected: hit.length + 1, Untouched: Object.keys(uses).length - hit.length - 1 }),
      },
      {
        title: "With a lock file",
        text: `The list names the version of ${name} from before, with its fingerprint. The bad one is not fetched, and nothing changes until you decide.`,
        scene: draw({ good: Object.keys(uses) }),
        counters: counters({ Affected: 0 }),
        lines: [1, 2, 3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "supply-chain-attacks",
  title: "Supply Chain Attacks",
  seoTitle: "Supply Chain Attacks: When a Package Goes Bad",
  description:
    "You chose three packages and got seven. See how one bad version far below reaches your program, and how lock files and fingerprints stop it.",
  intro:
    "A supply chain attack does not attack you, but something that you use, such as a small package that your program is built from. It then comes into your program by itself, with all its rights. Lock files, fingerprints and fewer packages keep it out.",
  code: [
    "careless: fetch the newest of everything",
    "careful: for each package in the lock file:",
    "  fetch exactly this version",
    "  its fingerprint fits the list?",
    "    if not: stop",
    "every day: compare the list with known holes",
  ],
  steps,
  input: [{ name: "name", label: "Which package goes bad?", value: "text" }],
  questions: [
    {
      after: "They can do what you can do",
      ask: "Your shop uses images, and images uses zip. Somebody publishes a bad zip. Is your shop affected?",
      options: ["Yes, it runs inside the shop too", "No, you never chose zip", "Only if you unpack files"],
      answer: 0,
      why: "Whatever comes along with a package you use runs in your program as well.",
    },
    {
      after: "Write down exactly what you use",
      ask: "The list says zip 1.4. Somebody swaps the file of 1.4 for a bad one. What will notice it?",
      options: ["The version number", "The name", "A fingerprint of the file"],
      answer: 2,
      why: "Name and number stay the same. Only the content has changed, and a fingerprint is made from the content.",
    },
  ],
  notes: [
    {
      title: "In practice",
      paragraphs: ["Put the lock file into your repository. On the build server, use the command that keeps to it, not the one that may change it."],
      code: [
        { language: "JavaScript (npm)", source: `npm ci --ignore-scripts   # exactly package-lock.json, and no install scripts\nnpm audit                 # known holes in what you use\nnpm ls zip                # who brings this package along?` },
        { language: "Python (pip)", source: `pip install --require-hashes -r requirements.txt` },
      ],
    },
    {
      title: "Ways in",
      list: [
        "The login of somebody who publishes packages is stolen, or they hand the project over to a stranger.",
        "Typosquatting: a package whose name is one typing mistake away.",
        "Dependency confusion: a public package with the name of one that your company uses internally, and a higher version number.",
        "The machine that builds the program is attacked, while the source stays clean.",
        "A step of your build comes from others as well. Pin those to an exact version, too.",
      ],
    },
    {
      title: "Make the damage small",
      list: [
        "Build in a place that has no keys to your real systems.",
        "Give the running program only the rights it needs, and let it talk only to the machines it must.",
        "Keep a list of all parts of each version that you have delivered. It is called an SBOM. When the next bad package is in the news, you know in a minute whether you have it.",
        "If a bad version did run: change every key and password it could reach, and not only the package.",
      ],
    },
    {
      title: "How this lesson was made",
      paragraphs: [
        "The packages are made up, but the fingerprints are real SHA-256 values of two short texts, and the tests calculate them again. The story of xz is public as CVE-2024-3094. The bad versions were 5.6.0 and 5.6.1, and Andres Freund reported them on 29 March 2024.",
      ],
    },
  ],
  keywords: ["dependency", "npm", "lock file", "typosquatting", "xz", "sbom", "package", "library", "integrity", "hash", "open source", "owasp"],
  related: [
    { path: "/security/digital-signatures", why: "How a maker can prove that a file comes from them." },
    { path: "/algorithms/depth-first-search", why: "How to find everything that hangs below a package." },
  ],
};
