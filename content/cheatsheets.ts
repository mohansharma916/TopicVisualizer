import type { Subject } from "@/lib/lesson";
import { work } from "./algorithms/big-o";
import { thousands } from "./kit";

/** Text, or the title of a lesson with its address. */
export type Cell = string | { text: string; path: string };
export type Table = { title: string; intro?: string; columns: string[]; rows: Cell[][]; note?: string };
export type CheatSheet = {
  slug: string;
  subject: Subject;
  title: string;
  seoTitle: string;
  description: string;
  intro: string;
  tables: Table[];
  /** The lesson whose picture is used when the page is shared. */
  cover: string;
  /** Makes it a comparison: the addresses of the lessons on what is compared. */
  compared?: string[];
};

export const sheetPath = ({ slug, compared }: Pick<CheatSheet, "slug" | "compared">) => `/${compared ? "compare" : "cheatsheets"}/${slug}`;

const lesson = (text: string, slug: string, subject: Subject = "algorithms"): Cell => ({ text, path: `/${subject}/${slug}` });

const sizes = [10, 1000, 1_000_000];
const growth = (name: Cell, example: string, stepsFor: (n: number) => number): Cell[] => [name, ...sizes.map((n) => thousands(stepsFor(n))), example];

const YEAR = 365 * 24 * 60; // minutes

/** How long a system may be down and still meet a target, in the largest unit that fits. */
export function downtime(percent: number, minutes: number) {
  const down = (minutes * (100 - percent)) / 100;
  const show = (n: number, unit: string) => `${Number(n.toPrecision(3))} ${unit}`;
  if (down >= 24 * 60) return show(down / 60 / 24, "days");
  if (down >= 60) return show(down / 60, "hours");
  return down >= 1 ? show(down, "minutes") : show(down * 60, "seconds");
}

/** Average requests each second, rounded to two digits. */
export const perSecond = (perDay: number) => thousands(Number((perDay / 86_400).toPrecision(2)));

export const cheatSheets: CheatSheet[] = [
  {
    slug: "big-o",
    subject: "algorithms",
    title: "Big-O Cheat Sheet",
    seoTitle: "Big-O Cheat Sheet: Data Structures and Sorting",
    description:
      "The time and memory cost of common data structures, sorting and searching on one page, with links to an animated lesson for each.",
    intro:
      "Big-O says how the work grows when the input grows. Here n is the number of items. Unless a table says otherwise, the costs are for the average case.",
    cover: "/algorithms/big-o",
    tables: [
      {
        title: "How fast each kind grows",
        columns: ["Cost", ...sizes.map((n) => `${thousands(n)} items`), "Example"],
        rows: [
          growth("O(1)", "Read a place in an array", work.constant),
          growth("O(log n)", "Binary search", work.log),
          growth("O(n)", "Look at each item", work.linear),
          growth("O(n log n)", "Merge sort", work.linearLog),
          growth("O(n²)", "Compare each with each", work.square),
          ["O(2ⁿ)", thousands(2 ** 10), "302 digits long", "301,030 digits long", "Try every combination"],
        ],
      },
      {
        title: "Data structures",
        columns: ["Structure", "Read by place", "Find a value", "Insert", "Remove"],
        rows: [
          [lesson("Array", "arrays"), "O(1)", "O(n)", "O(n)", "O(n)"],
          [lesson("Array, at its end", "arrays"), "O(1)", "O(n)", "O(1), averaged", "O(1)"],
          [lesson("Linked list", "linked-list"), "O(n)", "O(n)", "O(1) at a known node", "O(1) after a known node"],
          [lesson("Stack", "stack"), "Top only", "O(n)", "O(1) on top", "O(1) from the top"],
          [lesson("Queue", "queue"), "Front only", "O(n)", "O(1) at the back", "O(1) from the front"],
          [lesson("Hash table", "hash-table"), "No places", "O(1)", "O(1)", "O(1)"],
          [lesson("Balanced search tree", "binary-search-tree"), "O(log n) if it stores sizes", "O(log n)", "O(log n)", "O(log n)"],
          [lesson("Heap", "heap"), "Smallest only, O(1)", "O(n)", "O(log n)", "O(log n) for the smallest"],
          [lesson("Trie, for a word of L letters", "trie"), "No places", "O(L)", "O(L)", "O(L)"],
        ],
        note: "A hash table's worst case is O(n), when all keys land in the same bucket.",
      },
      {
        title: "Sorting",
        columns: ["Sort", "Best", "Average", "Worst", "Extra memory", "Keeps equal items in order"],
        rows: [
          [lesson("Insertion sort", "insertion-sort"), "O(n)", "O(n²)", "O(n²)", "O(1)", "Yes"],
          [lesson("Merge sort", "merge-sort"), "O(n log n)", "O(n log n)", "O(n log n)", "O(n)", "Yes"],
          [lesson("Quick sort", "quick-sort"), "O(n log n)", "O(n log n)", "O(n²)", "O(log n)", "No"],
          [lesson("Heap sort", "heap-sort"), "O(n log n)", "O(n log n)", "O(n log n)", "O(1)", "No"],
        ],
        note: "Insertion sort's best case is a list that is already sorted. In practice, use your language's built-in sort.",
      },
      {
        title: "Searching and graphs",
        columns: ["Algorithm", "Time", "Extra memory", "Needs"],
        rows: [
          ["Look through a list", "O(n)", "O(1)", "Nothing"],
          [lesson("Binary search", "binary-search"), "O(log n)", "O(1)", "A sorted array"],
          [lesson("Breadth-first search", "breadth-first-search"), "O(V + E)", "O(V)", "A graph with V nodes and E lines"],
          [lesson("Depth-first search", "depth-first-search"), "O(V + E)", "O(V)", "A graph with V nodes and E lines"],
          [lesson("Topological sort", "topological-sort"), "O(V + E)", "O(V + E)", "Arrows without a circle"],
          [lesson("Dijkstra, with a heap", "dijkstra"), "O((V + E) log V)", "O(V + E)", "No negative distances"],
          [lesson("Kruskal's spanning tree", "minimum-spanning-tree"), "O(E log E)", "O(V + E)", "Lines that work both ways"],
        ],
      },
    ],
  },
  {
    slug: "which-algorithm",
    subject: "algorithms",
    title: "Which Algorithm to Use",
    seoTitle: "Which Algorithm to Use: A Cheat Sheet of Patterns",
    description:
      "Match the words in a problem to an algorithm or data structure: sorted, in a row, shortest path, latest first and more, with animated lessons.",
    intro:
      "Most problems give away which technique they want. Find the words that sound like your question, then open the lesson to see how it works.",
    cover: "/algorithms/two-pointers",
    tables: [
      {
        title: "By the words in the question",
        columns: ["The question says", "Try", "Time"],
        rows: [
          ["Find something in a sorted list", lesson("Binary search", "binary-search"), "O(log n)"],
          ["Two values in a sorted list that add up to something", lesson("Two pointers", "two-pointers"), "O(n)"],
          ["Two values in an unsorted list that add up to something", lesson("Hash table", "hash-table"), "O(n)"],
          ["The best group in a row, a substring, the last 7 days", lesson("Sliding window", "sliding-window"), "O(n)"],
          ["The sum of any part of a list, asked many times", lesson("Prefix sums", "prefix-sums"), "O(1) each, after O(n) once"],
          ["The most urgent, or the 10 largest", lesson("Heap", "heap"), "O(log n) for each"],
          ["Seen before? How many of each?", lesson("Hash table", "hash-table"), "O(n)"],
          ["Matching pairs, undo, the latest one first", lesson("Stack", "stack"), "O(n)"],
          ["In order of arrival", lesson("Queue", "queue"), "O(1) for each"],
          ["Fewest steps from here to there", lesson("Breadth-first search", "breadth-first-search"), "O(V + E)"],
          ["Fastest way when steps take different times", lesson("Dijkstra", "dijkstra"), "O((V + E) log V)"],
          ["An order for tasks that need each other", lesson("Topological sort", "topological-sort"), "O(V + E)"],
          ["Join everything for the lowest cost", lesson("Minimum spanning tree", "minimum-spanning-tree"), "O(E log E)"],
          ["Are these two connected, while links keep coming in?", lesson("Union-find", "union-find"), "Almost O(1) for each"],
          ["Everything that begins with these letters", lesson("Trie", "trie"), "O(L), plus the results"],
          ["Is it connected? Is there a cycle? Every way through", lesson("Depth-first search", "depth-first-search"), "O(V + E) for the first two"],
          ["Folders in folders, or anything nested", lesson("Recursion", "recursion"), "Depends on the size"],
          ["Visit a tree in sorted order", lesson("Tree traversal", "binary-tree-traversal"), "O(n)"],
          ["Put things in order, and keep equal ones as they were", lesson("Merge sort", "merge-sort"), "O(n log n)"],
        ],
        note: "Finding every way through a graph can take far longer than O(V + E), because there may be a huge number of ways.",
      },
      {
        title: "By what you do most often",
        columns: ["You mostly", "Use", "Not"],
        rows: [
          ["Read by position", lesson("An array", "arrays"), "A linked list"],
          ["Look up by name or number", lesson("A hash table", "hash-table"), "A plain list"],
          ["Add and remove at one end", lesson("A stack", "stack"), "A linked list of your own"],
          ["Add at one end, remove at the other", lesson("A queue", "queue"), "An array, removing from its front"],
          ["Insert next to a place you already hold", lesson("A linked list", "linked-list"), "An array"],
          ["Always need the smallest", lesson("A heap", "heap"), "Sorting again each time"],
          ["Need it sorted while it changes", lesson("A balanced search tree", "binary-search-tree"), "A hash table"],
        ],
      },
      {
        title: "By the size of the input",
        intro: "A rough guide for a program that should finish in about a second.",
        columns: ["Items", "You can afford", "For example"],
        rows: [
          ["Up to 20", "O(2ⁿ)", "Trying every combination"],
          ["Up to 5,000", "O(n²)", "Comparing each with each"],
          ["Up to 1,000,000", "O(n log n)", "Sorting first"],
          ["Up to 100,000,000", "O(n)", "One pass over the items"],
          ["More", "O(log n) or O(1)", "Searching something already prepared"],
        ],
        note: "These assume a fast language and simple steps. In Python, take limits 10 to 100 times lower.",
      },
    ],
  },
  {
    slug: "system-design-numbers",
    subject: "system-design",
    title: "System Design Numbers",
    seoTitle: "System Design Numbers Cheat Sheet: Latency and Uptime",
    description:
      "The numbers for a quick system design estimate: latency from memory to another continent, requests per second, allowed downtime and data sizes.",
    intro:
      "You do not need exact numbers to plan a system. You need to know what is ten times, or a thousand times, slower than something else. Round everything, and calculate with powers of ten.",
    cover: "/system-design/how-a-request-travels",
    tables: [
      {
        title: "How long things take",
        columns: ["Action", "Roughly", "If memory took one second"],
        rows: [
          ["Read from memory", "100 ns", "1 second"],
          ["Read 4 KB from an SSD", "150 µs", "25 minutes"],
          ["Round trip inside one data centre", "500 µs", "1.4 hours"],
          ["Find a place on a spinning disk", "10 ms", "1.2 days"],
          [lesson("Round trip, California to the Netherlands", "how-a-request-travels", "system-design"), "150 ms", "17 days"],
        ],
        note: "These are widely quoted figures from around 2012. Today's SSDs and networks are often several times faster. The order stays the same, and the last one hardly changes, because distance sets it.",
      },
      {
        title: "Requests a day and a second",
        columns: ["Requests a day", "On average", "At a peak of 3 times that"],
        rows: [100_000, 1_000_000, 10_000_000, 100_000_000, 1_000_000_000].map((perDay) => [
          thousands(perDay),
          `${perSecond(perDay)} / s`,
          `${perSecond(perDay * 3)} / s`,
        ]),
        note: "A day has 86,400 seconds. For a quick estimate, call it 100,000. Plan for the peak and not the average; three times is only an example.",
      },
      {
        title: "Allowed downtime",
        columns: ["Target", "In a year", "In 30 days", "In a day"],
        rows: [99, 99.9, 99.95, 99.99, 99.999].map((percent) => [
          `${percent}%`,
          downtime(percent, YEAR),
          downtime(percent, 30 * 24 * 60),
          downtime(percent, 24 * 60),
        ]),
        note: "Two parts that both must work, each at 99.9%, give about 99.8% together. Two copies of which only one must work give far more than 99.9%, if they do not fail together.",
      },
      {
        title: "Sizes of data",
        columns: ["Size", "Bytes", "About"],
        rows: [
          ["1 KB", "1,000", "Half a page of text"],
          ["1 MB", "1,000,000", "A small photo"],
          ["1 GB", "1,000,000,000", "Fits in the memory of a phone"],
          ["1 TB", "1,000,000,000,000", "The disk of a laptop"],
          ["1 PB", "1,000,000,000,000,000", "A thousand such disks. Time to split the data"],
        ],
      },
      {
        title: "When something is too slow or too big",
        columns: ["The problem", "Try", "It costs you"],
        rows: [
          ["Too many requests for one server", lesson("Load balancing", "load-balancing", "system-design"), "Servers must not keep data of their own"],
          ["The same questions again and again", lesson("Caching", "caching", "system-design"), "Answers can be out of date"],
          ["Too much reading for one database", lesson("Replication", "replication", "system-design"), "Copies lag behind"],
          ["Too much writing or data for one database", lesson("Sharding", "sharding", "system-design"), "Some questions must ask every machine"],
          ["Slow work that can wait, or sudden peaks", lesson("Message queues", "message-queues", "system-design"), "The result comes later, and maybe twice"],
        ],
      },
    ],
  },
  {
    slug: "web-security",
    subject: "security",
    title: "Web Security Checklist",
    seoTitle: "Web Security Cheat Sheet: Attacks and Defences",
    description:
      "The common attacks on websites and what stops each one, plus a checklist for logins, cookies and headers, with animated lessons.",
    intro:
      "Most break-ins use a few well-known mistakes. This page lists them with the defence that really closes the hole, and a second wall in case somebody forgets the first.",
    cover: "/security/sql-injection",
    tables: [
      {
        title: "Attacks and what stops them",
        columns: ["Attack", "What happens", "What stops it", "Second wall"],
        rows: [
          [lesson("SQL injection", "sql-injection", "security"), "Typed text becomes a database command", "Parameterised queries", "A database account with few rights"],
          [lesson("Cross-site scripting", "cross-site-scripting", "security"), "Text from a visitor runs as a program", "Escape text where it goes out", "Content security policy"],
          [lesson("Request forgery", "cross-site-request-forgery", "security"), "Another site sends orders with your cookie", "A token in every form", "SameSite cookies"],
          [lesson("Stolen password table", "password-hashing", "security"), "All passwords can be read or guessed", "A slow hash with a salt", "A second factor"],
          [lesson("Guessing passwords", "rate-limiting", "security"), "A program tries many of them", "Limits for each address and account", "A second factor"],
          [lesson("Reading along", "tls", "networking"), "Others on the network see everything", "HTTPS on every page", "Strict-Transport-Security"],
          [lesson("Looking at other people's pages", "access-control", "security"), "/order/7 becomes /order/8 in the address", "Check on the server who may see it, every time", "Numbers that cannot be guessed"],
          [lesson("Phishing", "phishing-and-passkeys", "security"), "A false site asks for the password", "Passkeys", "A password manager that checks the name"],
          [lesson("Stolen session", "sessions", "security"), "Somebody else shows your cookie", "Secure and HttpOnly cookies, and HTTPS", "Sessions that end, and a list of devices"],
          [lesson("Bad or old packages", "supply-chain-attacks", "security"), "Somebody else's lines run in your program", "A lock file, and quick repairs of known holes", "Use fewer of them"],
          [lesson("Open ports", "firewalls", "security"), "A database answers the whole internet", "Allow what you need, stop the rest", "Passwords on everything inside, too"],
        ],
        note: "Missing checks on who may see or do something come first in the OWASP Top 10 of 2025, the best-known list of such mistakes.",
      },
      {
        title: "Settings worth having",
        columns: ["Setting", "Value to start with", "What it does"],
        rows: [
          ["Login cookie", "Secure; HttpOnly; SameSite=Lax", "Only over HTTPS, hidden from scripts, kept from other sites"],
          ["Strict-Transport-Security", "max-age=31536000", "The browser uses only HTTPS for a year"],
          ["Content-Security-Policy", "default-src 'self'", "Runs and loads only what comes from your own site"],
          ["X-Content-Type-Options", "nosniff", "The browser does not guess what a file is"],
          ["Referrer-Policy", "strict-origin-when-cross-origin", "Other sites do not see your full addresses"],
        ],
        note: "Try a content security policy with Content-Security-Policy-Report-Only first. It reports what would break, without breaking it.",
      },
      {
        title: "Checklist for a login",
        columns: ["Do", "Do not"],
        rows: [
          ["Allow long passwords, and let people paste them", "Ask for a special character and a new password every few months"],
          ["Refuse passwords that are known from thefts", "Store or log a password anywhere"],
          ["Say “name or password is wrong”", "Say which of the two is wrong"],
          [lesson("Offer passkeys or a second factor", "phishing-and-passkeys", "security"), "Rely on questions such as your first pet"],
          [lesson("Give a new session number after the login", "sessions", "security"), "Put it into the address"],
        ],
      },
    ],
  },
];
