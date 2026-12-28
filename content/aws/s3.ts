import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { area, at, bucket } from "../aws";
import { counters, line, spot } from "../kit";
import { machine } from "../machines";
import { note, table } from "../security";

/** One key of a bucket that keeps versions: the newest is last. A marker says “deleted”. */
export type Version = { id: string; marker?: true };
export type Command = "put" | "delete" | "undo";
export const commands: Command[] = ["put", "delete", "undo"];

/** Applies one request. `undo` removes the marker, if that is the newest version. */
export function apply(versions: Version[], command: Command): Version[] {
  const next = `v${1 + versions.reduce((most, { id }) => Math.max(most, Number(id.slice(1))), 0)}`;
  if (command === "put") return [...versions, { id: next }];
  if (command === "delete") return [...versions, { id: next, marker: true }];
  return versions.at(-1)?.marker ? versions.slice(0, -1) : versions;
}
/** What somebody gets who asks for the key alone. */
export const read = (versions: Version[]) => {
  const newest = versions.at(-1);
  return newest && !newest.marker ? newest : undefined;
};

type Row = { id: string; cells: string[]; tone?: Tone };
type Picture = { rows?: Row[]; name?: string; ask?: { text: string; tone?: Tone }; extra?: Entity[]; tone?: Tone };

/** A phone, a bucket and the objects in it. */
const draw = ({ rows = [], name = "shop-files", ask, extra = [], tone }: Picture = {}): Scene => ({
  entities: [
    ...machine("phone", "phone", [-10, 5], "shop"),
    ...bucket("bucket", [0, 5], name, tone),
    line("phone", "bucket"),
    ...(rows.length ? table("object", spot(6.2, 1 - rows.length), rows) : []),
    ...(ask ? [note(`ask-${ask.text}`, [-4.4, 7], ask.text, { host: "bucket", from: "phone", tone: ask.tone })] : []),
    ...extra,
  ],
});

const files: Row[] = [
  { id: "cat", cells: ["photos/cat.jpg", "2 MB"] },
  { id: "dog", cells: ["photos/dog.jpg", "3 MB"] },
  { id: "bill", cells: ["bills/7.pdf", "80 KB"] },
];
const marked = (id: string, tone: Tone) => files.map((row) => (row.id === id ? { ...row, tone } : row));

/** The versions of one key, newest on top. Older ones are pale. */
const versionRows = (versions: Version[]): Row[] =>
  versions.map(({ id, marker }, i): Row => ({ id, cells: [id, marker ? "deleted" : "cat.jpg"], tone: i < versions.length - 1 ? "muted" : marker ? "active" : "done" })).reverse();

const zones = (): Scene => ({
  entities: ["a", "b", "c"].flatMap((letter, i): Entity[] => [
    ...area(`zone${letter}`, [i * 6, 0], [4.5, 4.5], `zone ${letter}`),
    ...bucket(`disk${letter}`, at(i * 6 + 2.2, 2.2), undefined, "done"),
    note(`copy${letter}`, at(i * 6 + 2.2, 7.4), "cat.jpg", { tone: "done" }),
    line(`copy${letter}`, `disk${letter}`),
  ]),
});

const two = apply(apply([], "put"), "put");
const gone = apply(two, "delete");

const steps: Step[] = [
  {
    title: "The photos live on the server",
    text: "Your shop keeps its photos on the server's own disk. The disk gets full. You add a second server, and it has none of the photos. Then the first one is replaced, and they are gone.",
    scene: { entities: [...machine("phone", "phone", [-10, 5], "customer"), ...machine("server", "server", [0, 5], "server, disk full", { tone: "active" }), line("phone", "server"), ...table("object", spot(6.2, -2), marked("cat", "active"))] },
    counters: counters({ "Free space": "0 GB" }),
  },
  {
    title: "Put them into a bucket",
    text: "S3 stores files as objects in a bucket. You do not choose a disk or a size. The bucket never gets full, and one object can have up to 50 TB. Every server, or any program you allow, reaches the same objects over the network.",
    scene: draw({ rows: marked("cat", "done"), ask: { text: "put cat.jpg", tone: "done" } }),
    counters: counters({ Objects: 3 }),
    lines: [0, 1],
  },
  {
    title: "There are no folders",
    text: "Each object has a key, which is simply its name: photos/cat.jpg. The slash is a letter like any other. The AWS website draws folders, because people like them. In truth, a bucket is one long list of keys.",
    callout: { kind: "watch-out", text: "So you cannot rename a folder. Every object in it must be copied to a new key." },
    scene: draw({ rows: files, ask: { text: "list photos/" } }),
    lines: [1],
  },
  {
    title: "Several copies, in three zones",
    text: "When S3 says “saved”, your object is on several devices, in at least three zones. AWS designs it to lose almost nothing: with ten million objects, you can expect to lose one in ten thousand years.",
    scene: zones(),
    counters: counters({ Zones: "3 or more", Durability: "99.999999999%" }),
    lines: [2],
  },
  {
    title: "But it does what you say",
    text: "Somebody uploads the wrong picture as photos/cat.jpg. S3 replaces the old one at once, in every zone. All the copies are now copies of the mistake. Copies help against broken disks, not against people.",
    callout: { kind: "watch-out", text: "Many copies are not a backup." },
    scene: draw({ rows: marked("cat", "active"), ask: { text: "put cat.jpg", tone: "active" } }),
    lines: [1],
  },
  {
    title: "Keep every version",
    text: "Switch on versioning for the bucket. From now on, a second upload with the same key does not replace the first one. Both stay. Whoever asks for photos/cat.jpg gets the newest, and the old one is still there under its version.",
    callout: { kind: "cost", text: "You pay for every version in full, not only for what has changed." },
    scene: draw({ rows: versionRows(two), ask: { text: "put cat.jpg", tone: "done" } }),
    counters: counters({ "Versions kept": two.length, "You get": read(two)!.id }),
    lines: [3],
  },
  {
    title: "Deleting only adds a marker",
    text: "Now somebody deletes the photo. With versioning, S3 only puts a marker on top that says “deleted”. Whoever asks gets “404 not found”. Take the marker away, and the photo is back.",
    scene: draw({ rows: versionRows(gone), ask: { text: "delete cat.jpg", tone: "active" } }),
    counters: counters({ "Versions kept": gone.length, "You get": "404" }),
    lines: [3, 4],
  },
  {
    title: "Old things to a cheaper shelf",
    text: "Nobody looks at bills from last year. S3 has cheaper classes for such objects. Storing costs less there, but reading costs extra, and from the cheapest ones it takes hours. A lifecycle rule moves objects by itself, by their age.",
    scene: draw({ rows: [{ id: "new", cells: ["today", "Standard"], tone: "done" }, { id: "month", cells: ["after 30 days", "Standard-IA"] }, { id: "year", cells: ["after 1 year", "Deep Archive"], tone: "muted" }] }),
    lines: [5],
  },
  {
    title: "Closed, unless you open it",
    text: "A new bucket is private. Large data leaks happened because somebody opened one to the whole world. If a customer needs a single bill, your server signs a link to just this object, and it stops working after a few minutes.",
    callout: { kind: "idea", text: "Leave “Block Public Access” on, and hand out signed links." },
    scene: draw({ tone: "done", rows: marked("bill", "done"), ask: { text: "signed link", tone: "done" } }),
    lines: [6],
  },
  {
    title: "The whole idea",
    text: "S3 keeps objects in buckets, each under a key. It never gets full and hardly ever loses anything. Versioning protects you from your own mistakes, lifecycle rules save money, and a bucket stays private unless you open it.",
    scene: draw({ tone: "done", rows: files }),
  },
];

const MOST = 6;

/** The learner sends requests for one key to a bucket with versioning. */
export const build: BuildSteps = (values) => {
  const words = values.requests.toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (words.length < 1 || words.length > MOST) return { error: `Write between 1 and ${MOST} requests. You wrote ${words.length}.` };
  const wrong = words.find((word) => !commands.includes(word as Command));
  if (wrong) return { error: `"${wrong.slice(0, 20)}" can't be used. Write put, delete or undo.` };
  let versions: Version[] = [];
  const told = words.map((word, i): Step => {
    const [command, before] = [word as Command, versions];
    versions = apply(before, command);
    const newest = read(versions);
    const now = newest ? `Whoever asks for the photo gets ${newest.id}.` : "Whoever asks for the photo gets “404 not found”.";
    const text =
      command === "put"
        ? `A new version, ${versions.at(-1)!.id}. ${before.length ? "What was there before stays." : "It is the first one."} ${now}`
        : command === "delete"
          ? `S3 puts a marker on top, and removes nothing. ${now}`
          : versions === before
            ? `There is no marker on top, so there is nothing to undo. ${now}`
            : `The marker is taken away, and what was below it is on top again. ${now}`;
    return {
      title: `${i + 1}. ${{ put: "Save the photo", delete: "Delete the photo", undo: "Take the marker away" }[command]}`,
      text,
      scene: draw({ rows: versionRows(versions), ask: { text: command === "undo" ? "delete marker" : `${command} cat.jpg`, tone: command === "delete" ? "active" : "done" } }),
      counters: counters({ "Versions kept": versions.length, "You get": newest?.id ?? "404" }),
      lines: command === "put" ? [1, 3] : [4],
    };
  });
  return { steps: [{ title: "An empty bucket", text: `Versioning is on. ${words.length === 1 ? "One request is" : `${words.length} requests are`} on the way, all for photos/cat.jpg.`, scene: draw(), counters: counters({ "Versions kept": 0, "You get": "404" }) }, ...told] };
};

export const lesson: Lesson = {
  subject: "aws",
  slug: "s3",
  title: "S3: Files in a Bucket",
  seoTitle: "Amazon S3 Explained Visually: Buckets, Keys, Versions",
  description: "Watch S3 store a file in three zones, keep its old versions and hide a deleted one behind a marker. Send your own requests and see what is left.",
  intro:
    "Amazon S3 stores files as objects in buckets. Every object has a key, which is its full name, and S3 keeps copies of it in at least three zones. You never choose a disk or run out of space, and with versioning you can get back what somebody has overwritten or deleted.",
  code: [
    "bucket shop-files, in one region",
    "  put(key, data): key is the full name",
    "    copies in three zones, then say saved",
    "  versioning on: a put adds a version",
    "    delete adds a marker, nothing goes",
    "  lifecycle: after 30 days, a cheaper class",
    "  private: signed links for single objects",
  ],
  steps,
  input: [{ name: "requests", label: "put, delete or undo, up to 6", value: "put, put, delete, undo" }],
  questions: [
    {
      after: "Several copies, in three zones",
      ask: "S3 keeps copies in three zones. You overwrite a photo with the wrong one. Can S3 give you the old one back?",
      options: ["Yes, from another zone", "No, all copies are replaced", "Yes, for 30 days"],
      answer: 1,
      why: "The copies protect you from broken disks and zones. They all follow what you say, also when it is a mistake.",
    },
    {
      after: "Keep every version",
      ask: "Versioning is on, and somebody deletes the photo. What is in the bucket now?",
      options: ["Nothing", "Only the newest version", "All versions, and a marker on top"],
      answer: 2,
      why: "A delete without a version only adds a marker. The versions below it stay, and you still pay for them.",
    },
  ],
  notes: [
    {
      title: "Which class for which object?",
      list: [
        "Standard: read often. Nothing extra for reading.",
        "Standard-IA: read about once a month, but then at once. You pay for at least 30 days.",
        "Intelligent-Tiering: you do not know. S3 watches, and moves each object by itself, for a small fee.",
        "Glacier Instant Retrieval: read about once every three months, but then at once. At least 90 days.",
        "Glacier Flexible Retrieval and Glacier Deep Archive: for archives. An object must first be fetched back, which takes minutes to hours. At least 90 or 180 days.",
        "Two classes keep everything in a single zone, One Zone-IA and Express One Zone. Use them only for what you can make again.",
      ],
    },
    {
      title: "A signed link in Python",
      paragraphs: ["The link holds a signature made with the server's own rights. Anybody who has the link can use it until it runs out, so keep the time short."],
      code: [
        {
          language: "Python",
          source: `import boto3

s3 = boto3.client("s3")

link = s3.generate_presigned_url(
    "get_object",
    Params={"Bucket": "shop-files", "Key": "bills/7.pdf"},
    ExpiresIn=300,  # seconds
)`,
        },
      ],
    },
    {
      title: "Good to know",
      list: [
        "S3 is not a disk. You cannot change one line in the middle of an object. You put the whole object again.",
        "After a put, everybody reads the new object at once, and lists show it at once.",
        "If two programs put the same key at the same time, the later one wins, and nobody is warned.",
        "A bucket lies in one Region. If you want it in a second one, switch on replication.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Opening a bucket to the whole world, because a picture did not show.",
        "Switching on versioning, and never removing old versions. A lifecycle rule can do it.",
        "Sending every picture through your own server. Let browsers fetch it from CloudFront or by a signed link.",
        "Moving millions of tiny objects to a cheaper class. Several classes count each one as at least 128 KB.",
      ],
    },
  ],
  keywords: ["simple storage service", "bucket", "object storage", "key", "versioning", "delete marker", "lifecycle", "glacier", "presigned url", "durability", "storage class"],
  related: [
    { path: "/aws/iam", why: "Who may read and delete these objects." },
    { path: "/aws/lambda", why: "Run a function whenever a new object arrives." },
  ],
};
