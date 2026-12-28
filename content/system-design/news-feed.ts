import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Scene } from "@/lib/scene";
import { count, counters, line, readNumber } from "../kit";
import { leftOf, machine, message, type Place } from "../machines";

/** Work done on publish vs. read for push, pull, and hybrid feed strategies. */
export function feedStrategy(followers: number, celebLimit = 10_000) {
  const isCelebrity = followers >= celebLimit;
  return {
    mode: isCelebrity ? "hybrid-pull" : "fanout-write",
    writeCopies: isCelebrity ? 0 : followers,
  };
}

const places = {
  author: [-10, 6.6],
  api: [-4, 6.6],
  f0: [3.5, 1.2],
  f1: [3.5, 6.6],
  f2: [3.5, 12],
  reader: [10, 6.6],
} satisfies Record<string, Place>;

type Picture = {
  mode: "pull" | "push" | "celeb";
  messages?: Entity[];
};

function draw({ mode, messages = [] }: Picture): Scene {
  const entities: Entity[] = [
    ...machine("phone", "author", places.author, mode === "celeb" ? "celebrity (10M)" : "Ann posts"),
    ...machine("server", "api", places.api, mode === "pull" ? "feed query" : "fan-out worker"),
    ...machine("cache", "f0", places.f0, "Ben's feed", { tone: mode === "push" ? "done" : undefined, nameBeside: true }),
    ...machine("cache", "f1", places.f1, "Cat's feed", { tone: mode === "push" ? "done" : undefined, nameBeside: true }),
    ...machine("cache", "f2", places.f2, mode === "celeb" ? "10M queues!" : "Dan's feed", {
      tone: mode === "celeb" ? "active" : mode === "push" ? "done" : undefined,
      nameBeside: true,
    }),
    ...machine("phone", "reader", places.reader, "Ben reads"),
    line("author", "api"),
    line("api", "f0"),
    line("api", "f1"),
    line("api", "f2"),
    line("f0", "reader"),
  ];
  return { entities: [...entities, ...messages], focus: ["author", "api", "f0", "reader"] };
}

const steps: Step[] = [
  {
    title: "Fetching 500 friends' posts on read is slow",
    text: "Ben opens his home feed. If the server checks every one of the 500 people Ben follows in the database and sorts their posts on the fly, loading takes seconds.",
    scene: draw({
      mode: "pull",
      messages: [message("slow", "reader", leftOf(places.reader), { text: "500 DB", tone: "active", from: "f0", size: 0.78 })],
    }),
    counters: counters({ "People followed": 500, "Feed load": "Slow (2s)" }),
  },
  {
    title: "Fan-out on write: pre-build each follower's feed",
    text: "When Ann posts photo #9, a background worker pushes #9 straight into the cached feed list of every follower—Ben, Cat and Dan.",
    callout: { kind: "idea", text: "Do the sorting work once when someone posts, so reading a feed is a single 5 ms cache lookup." },
    scene: draw({
      mode: "push",
      messages: [
        message("p0", "f0", leftOf(places.f0), { text: "#9", tone: "done", from: "api", size: 0.78 }),
        message("p1", "f1", leftOf(places.f1), { text: "#9", tone: "done", from: "api", size: 0.78 }),
        message("p2", "f2", leftOf(places.f2), { text: "#9", tone: "done", from: "api", size: 0.78 }),
      ],
    }),
    counters: counters({ "Writes on post": "3 feeds", "Read speed": "~5 ms" }),
    lines: [0, 1, 2],
  },
  {
    title: "Ben's feed opens in milliseconds",
    text: "Now when Ben opens the app, his feed list is already built in memory. One read grabs the top 20 post IDs right away.",
    scene: draw({
      mode: "push",
      messages: [message("fast", "reader", leftOf(places.reader), { text: "5 ms", tone: "done", from: "f0", size: 0.78 })],
    }),
    counters: counters({ "Feed load": "5 ms", "DB scans": 0 }),
    lines: [3],
  },
  {
    title: "Where push breaks: the celebrity problem",
    text: "A singer with 10 million followers posts once. Fan-out on write would try to update 10,000,000 separate caches at once—clogging queues for minutes!",
    callout: { kind: "watch-out", text: "One celebrity post turns into 10 million writes if you push to everyone." },
    scene: draw({
      mode: "celeb",
      messages: [message("flood", "f2", leftOf(places.f2), { text: "10M!", tone: "active", from: "api", size: 0.78 })],
    }),
    counters: counters({ Followers: "10,000,000", "Push writes": "10M (overload)" }),
  },
  {
    title: "Use a hybrid: push friends, pull celebrities",
    text: "Push posts from normal users into followers' feeds at write time, and keep celebrity posts out of fan-out. When Ben loads his feed, merge his pre-built cache with the few celebrities he follows.",
    callout: { kind: "idea", text: "Hybrid fan-out gets 5 ms reads without choking on 10M-follower accounts." },
    scene: draw({ mode: "push" }),
    counters: counters({ Friends: "Push on write", Celebrities: "Pull & merge" }),
    lines: [4, 5],
  },
  {
    title: "What it costs: memory & inactive users",
    text: "Pre-building feeds for users who haven't opened the app in months wastes cache RAM. Skip fan-out for inactive accounts and build their feed on demand if they return.",
    callout: { kind: "cost", text: "Fan-out on write uses extra cache storage and queues to buy ultra-fast reads." },
    scene: draw({ mode: "push" }),
  },
  {
    title: "The whole idea",
    text: "Pre-compute home feeds in memory when ordinary users post (fan-out on write), skip fan-out for massive celebrity accounts and merge them at read time (hybrid), and ignore inactive users.",
    scene: draw({ mode: "push" }),
  },
];

export const build: BuildSteps = (values) => {
  const followers = readNumber(values.followers, "Author followers", 1, 10_000_000);
  if (typeof followers === "string") return { error: followers };

  const res = feedStrategy(followers);
  const isCeleb = res.mode === "hybrid-pull";

  return {
    steps: [
      {
        title: `Author with ${followers.toLocaleString("en")} followers posts`,
        text: isCeleb
          ? `${followers.toLocaleString("en")} followers crosses the 10,000 threshold, so pushing to every cache would create ${followers.toLocaleString("en")} writes.`
          : `With ${count(followers, "follower")}, the worker pushes the new post ID into ${followers.toLocaleString("en")} cached feeds in milliseconds.`,
        scene: draw({ mode: isCeleb ? "celeb" : "push" }),
        counters: counters({ Followers: followers.toLocaleString("en"), Strategy: isCeleb ? "Hybrid pull" : "Fan-out write" }),
        lines: isCeleb ? [4, 5] : [0, 1, 2],
      },
      {
        title: isCeleb ? "0 fan-out writes; merged on read" : `${res.writeCopies.toLocaleString("en")} caches updated`,
        text: isCeleb
          ? "The post stays in the celebrity's own timeline and is merged into followers' feeds only when active readers load the app."
          : `All ${res.writeCopies.toLocaleString("en")} followers now see the post in ~5 ms on their next app open.`,
        scene: draw({ mode: "push", messages: [message("b-ok", "reader", leftOf(places.reader), { text: "5 ms", tone: "done", from: "f0", size: 0.78 })] }),
        counters: counters({ "Push writes": res.writeCopies.toLocaleString("en"), "Reader load": "~5 ms" }),
        lines: isCeleb ? [4, 5] : [3],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "system-design",
  slug: "news-feed",
  title: "News Feed",
  seoTitle: "Design a News Feed Explained With Animations",
  description:
    "See how social feeds balance fan-out on write vs. fan-out on read, and how hybrid delivery solves the 10M-follower celebrity problem.",
  intro:
    "A social news feed must feel instant for millions of readers while people post constantly. Pushing posts into followers' caches makes reading instant, except for massive celebrity accounts where pulling on read saves millions of writes.",
  code: [
    "on post(author, item):",
    "  if author.followers < 10_000:",
    "    for f in followers: feed_cache[f].push(item)",
    "on read_feed(user):",
    "  items = feed_cache[user]      // friends",
    "  return merge(items, pull_celebrities(user))",
  ],
  steps,
  input: [{ name: "followers", label: "Author followers, 1 to 10,000,000", value: "350" }],
  questions: [
    {
      after: "Fan-out on write: pre-build each follower's feed",
      ask: "Why does fan-out on write struggle when a celebrity with 10 million followers posts?",
      options: [
        "Updating 10 million feed caches for one post overwhelms queues and wastes writes on inactive users",
        "Databases cannot store posts by famous users",
        "Readers refuse cached feeds",
      ],
      answer: 0,
      why: "A single post triggers 10M cache updates at once, delaying updates for everyone else.",
    },
    {
      after: "Use a hybrid: push friends, pull celebrities",
      ask: "In a hybrid feed, how does a reader see posts from both a close friend and a 10M-follower celebrity?",
      options: [
        "Wait 24 hours for a nightly batch job",
        "Read the pre-built cache for friends and merge the celebrity's recent posts on read",
        "Poll the celebrity's phone directly",
      ],
      answer: 1,
      why: "A user usually follows only a handful of mega-accounts, so merging their recent posts into the pre-built feed is fast.",
    },
  ],
  notes: [
    {
      title: "Store IDs in feed caches, not full posts",
      paragraphs: [
        "Keep only tiny (post_id, author_id, timestamp) tuples inside each user's feed cache, then hydrate text/images from a shared post cache so editing or deleting a post updates everywhere immediately.",
      ],
    },
    {
      title: "Ranking vs. chronological",
      list: [
        "Chronological feeds simply pull the top N IDs by timestamp.",
        "Ranked feeds fetch ~200 candidate IDs from cache + celebrities and score them before returning the top 20.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Pushing into feeds of users who have not logged in for 6 months.",
        "Duplicating full post text and image URLs inside millions of follower lists.",
      ],
    },
  ],
  keywords: ["news feed", "fan out on write", "fan out on read", "celebrity problem", "twitter feed", "system design interview"],
  related: [
    { path: "/system-design/caching", why: "Feed lists live in fast in-memory caches for 5 ms reads." },
    { path: "/system-design/pub-sub", why: "Publishing one post to many downstream fan-out workers." },
  ],
};
