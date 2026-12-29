# TopicVisualizer Roadmap

One site that teaches many technical subjects through animated, step-by-step visuals.
Seven subjects: Algorithms, System Design, Protocols, Electronics, Cybersecurity, AI and LLMs, AWS.

Phases are in order. A phase is finished only when every item under **Done when** is true.

## Contents

1. [Product](#1-product)
2. [Reference sites: what we match and what we beat](#2-reference-sites-what-we-match-and-what-we-beat)
3. [Tech stack](#3-tech-stack)
4. [Architecture](#4-architecture)
5. [Motion specification](#5-motion-specification)
6. [Visual design](#6-visual-design)
7. [SEO plan](#7-seo-plan)
8. [Phases](#8-phases)
9. [Curriculum](#9-curriculum)
10. [Quality bar for every lesson](#10-quality-bar-for-every-lesson)
11. [Risks](#11-risks)
12. [Open decisions](#12-open-decisions)
13. [Backend](#13-backend)

---

## 1. Product

**For:** students, interview candidates and self-taught developers who understand things better by seeing them move.

**Promise:** open a lesson and understand one idea in 5 to 10 minutes. The basics of every subject need no account.

**What a lesson is:** 6 to 12 steps. Each step has one picture, one short explanation and one idea. The learner moves at their own pace, forwards or backwards.

**Not building at launch:** accounts, payments, comments, a CMS, an AI tutor, a mobile app. Accounts and payments come later, in Phases 13 to 19.

**Who sees what**

| | Without an account | With a free account |
|---|---|---|
| The first 30% of every subject, 90 of 287 lessons | Whole | Whole |
| The other lessons | Title, introduction and first 3 steps | Whole |
| Practice, comparisons, cheat sheets | Whole | Whole |
| Saved progress, bookmarks, own page | In this browser only | On every device |

---

## 2. Reference sites: what we match and what we beat

Observed in the public pages and code of the four sites in December 2026.

| Reference | What it does well | We match it with |
|---|---|---|
| Algo Lab | Isometric blocks, pseudocode and live counters in step | Phase 2 and 3 |
| System Design | Problem-first stories, live metrics, moving requests | Phase 5 |
| Protocol Explorer | Packet table, network map, sequence view, byte decoding | Phase 7 |
| Electronics 101 | Live circuits you can change | Phase 8 |

**Where we can do better**

- **Search visibility.** Three of the four send almost no lesson text in their HTML, and their sitemaps list one page or are missing. Ours sends every lesson as real, readable HTML.
- **One home.** Related lessons link across subjects: hashing → consistent hashing → load balancing.
- **Fast start.** Electronics 101 prepares all 68 lessons before showing anything. We load only the open lesson.

We match the quality, not the artwork. Our illustrations, wording, lesson order, colours and name are our own.

---

## 3. Tech stack

| Part | Choice | Note |
|---|---|---|
| Framework | Next.js 16, App Router | Every lesson is pre-built as a static page |
| Language | TypeScript, strict mode | Mistakes in lesson files fail the build |
| UI | React 19 | Comes with Next.js |
| Visuals | SVG | First picture is in the HTML, before JavaScript loads |
| Animation | Motion (`motion/react`) | Can be interrupted and reversed mid-movement |
| Styling | CSS Modules and CSS variables | Built into Next.js |
| Lessons | TypeScript files | No database |
| Progress | localStorage | One device only |
| Share images | `next/og` | One per lesson, built automatically |
| Unit tests | Vitest | Algorithms, projection, lesson validation |
| Browser tests | Playwright | Added in Phase 2 |
| Hosting | Vercel | |
| 3D | React Three Fiber | Only if Phase 8 proves SVG is not enough |

Installed locally when this was written: Node 24.11, pnpm 11.25.

---

## 4. Architecture

### Folders

```text
app/
  page.tsx                      home
  [subject]/page.tsx            subject page
  [subject]/[lesson]/page.tsx   lesson page
  sitemap.ts  robots.ts
components/
  player/                       controls, step bar, keyboard
  scene/                        isometric stage and pieces
  panels/                       code, counters, packet table
  shell/                        header, sidebar, search
content/
  algorithms/binary-search.ts   one file per lesson
  system-design/  protocols/  electronics/
lib/
  iso.ts                        isometric projection
  lessons.ts                    lesson list, order, lookup
  progress.ts
```

### A step is a complete picture

Each step describes everything on screen, never "move this from the last step". The player compares two pictures by object `id` and animates the difference.

```ts
type Step = {
  title: string
  text: string
  callout?: { kind: 'idea' | 'watch-out' | 'cost'; text: string }
  scene: Scene
  panel?: PanelState
}

type Scene = {
  entities: Entity[]            // block, server, database, label...
  links?: Link[]                // wires and arrows between ids
  travels?: Travel[]            // packets that move along links
  focus?: string[]              // what the camera frames
}
```

This makes back, replay and jump-to-step work with no extra code in any lesson.

- **Algorithms:** the real algorithm runs and records its steps. The picture cannot disagree with the logic.
- **System design and protocols:** steps are written by hand.
- **Electronics:** values come from a small circuit calculator.

### What runs where

- **Server, at build time:** title, all step text, first picture, navigation, structured data.
- **Browser:** the player, animation, search, progress.
- **Backend, from Phase 13:** accounts, saved progress, Pro. See [Backend](#13-backend).

### Isometric projection

```text
screenX = (x - y) * cos(30°)
screenY = (x + y) * sin(30°) - z
```

Lessons only use grid coordinates. Pieces further back are drawn first.

---

## 5. Motion specification

This is the feature people will remember, so it has numbers.

### What the references do

- **Timing:** scene movements mostly last 180 to 600 ms. Algo Lab's camera takes 620 to 860 ms.
- **Curves:** interface movement mostly uses a fast start and soft landing, `cubic-bezier(.2,.7,.2,1)`. System Design adds a slight overshoot for things that pop in.
- **Technique:** both lesson sites I inspected closely, Algo Lab and System Design, redraw the scene with their own frame-by-frame code. Motion gives us that loop ready-made.

### Our motion tokens

| Token | Duration | Curve | Used for |
|---|---|---|---|
| `press` | 120 ms | `.2,.7,.2,1` | Buttons, hover |
| `ui` | 220 ms | `.2,.7,.2,1` | Panels, menus, text changes |
| `enter` | 380 ms | `.34,1.56,.64,1` | A new object appears |
| `exit` | 220 ms | `.4,0,1,1` | An object leaves |
| `move` | 520 ms | `.65,0,.35,1` | An object changes place or size |
| `travel` | 600–1200 ms, by distance | `.65,0,.35,1` | Packets and requests |
| `camera` | 700 ms | `.65,0,.35,1` | Pan and zoom |

All durations live in one file. Lessons use the names, never raw numbers.

### Order inside a step

1. Old objects leave.
2. The camera moves.
3. Objects that stay move to their new place.
4. New objects appear, 60 ms apart.
5. Packets travel.
6. Labels and counters update as the thing they describe happens.

Phases overlap by about 30%. A normal step settles within 1.8 seconds. A long journey may take up to 4.

### Rules

1. Movement always explains something: cause, order, distance or quantity.
2. One main movement at a time.
3. The same object keeps its `id`, so it moves instead of fading out and back in.
4. Pressing Next mid-animation continues from the current position. It never jumps or queues.
5. Back animates too.
6. Idle movement is subtle and stops when the tab is hidden.
7. With "reduce motion" turned on in the system, steps change instantly or with a short fade, and nothing is lost.
8. Colour is never the only signal.

### Signature movements

| Movement | Where |
|---|---|
| Block lifts, slides and drops | Swaps, inserts |
| Pointer glides along a row | Two pointers, binary search |
| Half the row sinks and fades | Binary search |
| Packet follows a wire and squashes slightly on arrival | Networks, system design |
| Server shakes, dims, traffic reroutes | Failover |
| Queue fills and drains | Message queues |
| Packet opens into its bytes | Protocols |
| Dots flow along a wire, faster with more current | Electronics |

### Performance targets

- 60 fps on a mid-range laptop, and no visible stutter on a mid-range Android phone.
- At most about 150 moving SVG elements per scene.
- Animate position and opacity where possible; avoid SVG blur and filters.
- React does not re-render on every frame.

---

## 6. Visual design

- **Look:** painted blocks. Solid isometric shapes with three shades each, no outlines, on a plain sky-blue floor (navy in dark mode).
- **Identity:** one shared layout, with one accent colour per subject.
- **Themes:** light and dark from the first day.
- **Type:** one text font and one code font, self-hosted through `next/font`.

**Desktop lesson page**

```text
+-----------+-----------------------------+--------------+
| Lessons   | Title                       | Step 3 / 8   |
| sidebar   |                             | Explanation  |
|           |        Visual stage         | Key idea     |
|           |                             | Back   Next  |
|           +-----------------------------+--------------+
| Progress  | Step bar                    | Code / data  |
+-----------+-----------------------------+--------------+
```

**Phone:** the stage stays at the top, explanation below, Back and Next fixed within thumb reach. The lesson list becomes a drawer.

**Object kit**

| Set | Pieces |
|---|---|
| Common | Block, platform, label, arrow, wire, pointer, highlight, zone |
| Algorithms | Array cell, node, tree edge, stack, bucket, table grid |
| System design | User, laptop, phone, server, database, cache, queue, load balancer, cloud, region |
| Protocols | Router, switch, access point, resolver, packet, lock, certificate |
| Electronics | Battery, wire, resistor, LED, capacitor, switch, transistor, meter |

---

## 7. SEO plan

### Page types

| URL | Aims at searches like |
|---|---|
| `/` | The brand |
| `/algorithms` | "learn algorithms visually" |
| `/algorithms/binary-search` | "binary search visualization", "how does binary search work" |
| `/cheatsheets/big-o` | "big o cheat sheet" |
| `/compare/tcp-vs-udp` | "tcp vs udp" |

### Technical

- [x] Every lesson pre-built with `generateStaticParams`
- [x] The full text of every step in the HTML, shown as a readable "Lesson notes" section under the player
- [x] Steps use `#step-3` links, so they never create duplicate pages
- [x] Unique title, description and canonical URL for each page
- [x] `sitemap.ts` and `robots.ts` generated from the lesson list
- [x] Structured data: `BreadcrumbList` on all pages, `LearningResource` on lessons, `Course` on subject pages
- [x] A share image per lesson, showing its own scene
- [x] One `h1` per page, note sections as `h2`, steps as `h3`
- [x] SVG stages have a text title and description
- [ ] Real 404 pages, and redirects whenever a URL changes

### Speed targets (75th percentile, mobile)

| Measure | Target |
|---|---|
| Largest Contentful Paint | under 2.5 s |
| Interaction to Next Paint | under 200 ms |
| Cumulative Layout Shift | under 0.1 |
| JavaScript on a lesson page | under 200 KB compressed |

### Content

- Research search terms before writing each batch, and give each lesson one main question to answer.
- Answer that question in the first two sentences.
- Notes add what the animation cannot: complexity, code, common mistakes, when to use it.
- Each lesson links to what comes before, what comes next and one related subject.
- Publish finished lessons in small batches. Thin pages hurt the whole site.

### Growth

- [ ] Own domain before launch; moving from `vercel.app` later costs rankings
- [ ] Google Search Console and Bing Webmaster Tools
- [ ] Short clips of the best animations for X, LinkedIn, Reddit and YouTube Shorts
- [ ] An embeddable player that links back to the lesson
- [ ] Monthly review: improve pages ranking 5 to 20 before writing new ones

New sites usually take months to earn search traffic. Social clips are the early source of visitors.

---

## 8. Phases

### Phase 0: Foundation

- [x] Create the Next.js project with TypeScript, linting and Vitest
- [x] Start a git repository
- [x] Colour, spacing, type and motion tokens
- [x] Light and dark themes with no flash on load
- [ ] Deploy an empty page to Vercel

**Done when:** a change can go from this computer to a live URL, with checks passing.

### Phase 1: Visual direction and scene engine

- [x] Three style samples of the same scene; painted blocks chosen
- [x] Isometric projection, with tests
- [x] Block, platform, label, arrow and pointer pieces
- [x] Compare scenes by `id`: enter, move, exit
- [x] Correct front-to-back order while objects move
- [x] Camera framing
- [x] Reduced-motion mode
- [x] A private playground page for testing pieces

**Done when:** a 10-block scene changes between three layouts smoothly, can be interrupted at any moment and holds 60 fps.

### Phase 2: Lesson player and first lesson

- [x] Next, Back, Play, Replay, speed and step bar
- [x] Keyboard: arrows, Space, R
- [x] Swipe on phones
- [x] Explanation panel, callouts, pseudocode with the active line, live counters
- [x] `#step-n` links that open the right step
- [x] **Binary Search** lesson, recorded from the real algorithm
- [x] Learner can enter their own numbers and target
- [x] Playwright test covering the whole lesson
- [x] Lesson page SEO from section 7

**Still to do:** try it on three people who don't know the topic, and on a real phone.

**Done when:** Binary Search holds up beside an Algo Lab lesson, and three people who don't know the topic can explain it back after using it. **Do not add lessons before this passes.**

### Phase 3: Prove the format on algorithms

- [x] Five lessons that stress different visuals: Two Pointers, Linked List, Merge Sort, Binary Tree Traversal, Breadth-First Search
- [x] Node, edge, tree and graph pieces
- [x] Automatic checks on every lesson: unique ids, valid links, text length, required SEO fields
- [x] A short lesson-writing guide (`content/README.md`)

**Done when:** the sixth lesson needs a content file and no changes to the player.

### Phase 4: The site around the lessons

- [x] Home page with a live animated scene
- [x] Subject pages
- [x] Sidebar, saved progress, "continue where you left off"
- [x] Search with ⌘K
- [x] Previous, next and related lessons
- [x] Sitemap, structured data, share images
- [x] Privacy-friendly analytics: lesson started, step reached, lesson finished

**Done when:** a visitor landing on any lesson from Google can find the next one, and Lighthouse SEO and accessibility both score at least 95.

### Phase 5: System Design

- [x] Server, database, cache, queue and load balancer pieces
- [x] Requests travelling along wires, with failure and overload states
- [x] Live metrics: latency, requests per second, hit rate
- [x] First six lessons: How a Request Travels, Load Balancing, Caching, Replication, Sharding, Message Queues

**Done when:** both subjects run on the same player with no subject-specific code inside it.

### Phase 6: Public launch

- [x] 20 finished lessons: 14 algorithms and 6 system design
- [x] Three cheatsheets: `/cheatsheets/big-o`, `/cheatsheets/which-algorithm` and `/cheatsheets/system-design-numbers`
- [ ] Domain, Search Console, analytics
- [ ] Test on Safari, Chrome, Firefox, a real iPhone and a real Android phone
- [ ] Full keyboard and screen-reader pass
- [ ] Error monitoring
- [ ] Launch posts with animation clips

**Done when:** the site is public, indexed and has no known serious bugs.

### Phase 7: Protocols

- [x] Network map with router, resolver and server
- [x] Packet table in step with the animation
- [x] Sequence diagram view of the same data
- [x] Packet inspector: click a field, see its bytes
- [x] First six lessons: DNS, TCP, UDP, HTTP, TLS, DHCP

**Done when:** map, table and sequence view all come from one list of packets, and the bytes are checked against real captures.

### Phase 8: Electronics

- [x] Build one LED and resistor lesson in SVG and one in 3D; choose from the result: SVG. With a fixed camera the two look almost the same, and the 3D library alone adds 137 KB
- [x] Circuit calculator for batteries, resistors, LEDs and switches, with tests
- [x] Sliders that change the circuit live
- [x] Current flow, and a schematic view
- [x] Add time-based parts: capacitors, then transistors
- [x] First seven lessons: Closed Loop, Ohm's Law, Series and Parallel, LED and Resistor, Voltage Divider, Capacitor Charging, Transistor as a Switch

**Done when:** calculated values match hand-worked answers, and changing a slider updates the scene immediately.

### Phase 9: Practice and growth

- [x] "Predict the next step" questions inside lessons: two in each
- [x] Practice problems and challenges: one page for each subject
- [x] Comparison pages: nine
- [x] Embeddable player: `/embed/<subject>/<lesson>`, with a line to copy on every lesson page
- [ ] After launch: see which of these are used, and remove the others. Answers are counted as "Question answered"; the rest shows in page views
- [ ] Languages: decided against for now, English only
- [ ] Accounts: moved to Phase 14

**Done when:** each addition is measured and kept only if learners use it.

### Phase 10: Cybersecurity

- [x] Fifth subject, told from the side of the defender
- [x] First eight lessons: Password Hashing, Two-Factor Codes, Public-Key Encryption, Digital Signatures, SQL Injection, Cross-Site Scripting, Cross-Site Request Forgery, Rate Limiting
- [x] Practice page, two comparisons and a web security checklist
- [x] The other six, so the subject is complete: Sessions, Man in the Middle, Phishing and Passkeys, Access Control, Supply Chain Attacks, Firewalls

**Done when:** every hash, code and key is calculated again by the tests, and each attack is shown together with what stops it.

### Phase 11: Layout and visual upgrade

- [x] Three parts on a wide screen: course panel, scene, step panel. Tabs for Learn, Practice, Compare and Cheat sheets, each with its own page
- [x] Course panel with a folder per subject, progress on every lesson, and a menu with the same content on phones
- [x] Scene on a floor with grid and shadows, numbers on tiles with what they were before, and a timeline that names every step
- [x] Parts of a picture can be chosen, are marked and explained; traffic can be held still
- [x] System design: steady traffic, how busy each server is, more detailed machines
- [x] Electronics: more lifelike parts, drawn in `lib/parts.ts`. The rings of a resistor are its real colour code
- [x] System design: queues that visibly grow, and servers and workers the learner can stop while the system runs

**Done when:** someone who sees a lesson beside the references finds ours as lively and as easy to look around in.

### Phase 12: The rest of the curriculum

Small batches, one subject at a time.

- [x] Algorithms, first batch: Prefix Sums, Insertion Sort, Quick Sort, Binary Search Tree, Heap, Heap Sort
- [x] Algorithms, second batch: Trie, Graph Basics, Topological Sort, Dijkstra, Union-Find, Minimum Spanning Tree
- [ ] Algorithms: the other 16
- [ ] System design: 18
- [ ] Protocols: 10
- [ ] Electronics: 11
- [x] AI and LLMs, first batch: Tokens, How an LLM Writes, Embeddings, RAG, AI Agents and Tool Calling, LangChain, LangGraph
- [x] AI and LLMs, second batch: Neural Networks, How a Model Learns, Attention, Context Window, MCP, Prompt Injection
- [x] AI and LLMs, third batch: Training an LLM, Vector Search, Fine-Tuning, Writing Prompts, Structured Output, Several Agents Together, Agent Memory, Testing AI Answers
- [x] AWS, seventh subject, first batch: Regions and Availability Zones, IAM, VPC, S3, EC2 Auto Scaling, ECS, Lambda. Facts checked against the AWS documentation in December 2026

### Phase 13: Backend foundation

Nothing changes for learners yet. How it fits together: [Backend](#13-backend).

- [ ] Sign in to AWS with a user of its own, not the root account. The tool to use is `~/aws-cli/aws`: the older one that `aws` starts does not know the new Amplify commands
- [x] Postgres and sign-in running on our own computer, in Docker, with `amplify.jsonc` describing them
- [x] First tables, with their access rules in the same migration
- [x] Lessons that need an account are no longer made at build time. Our server makes them at the first visit, and sends the hidden steps only to people who are signed in. Build: 179 MB before, 146 MB after; routes: 394 KB before, 286 KB after
- [x] `lib/backend.ts`: one client, loaded only when somebody signs in or is signed in, so lesson pages do not get heavier
- [x] A test that signs in as two people and shows that neither can read or change the other's rows
- [ ] Create the backend in `preview` with one deploy from the command line: a push to GitHub does not create it. Turn off preview deployments for forks first, or Amplify refuses
- [ ] Check it in `preview`, then add it to production
- [ ] Work on a branch from here on. Every push to `main` goes live, and brings its database changes with it

**Done when:** a row can be saved and read in `preview`, the access test passes, and every lesson still works with the backend switched off.

### Phase 14: Accounts

- [x] The 30% rule, on lesson pages, in embeds and on the server. Without a backend every lesson stays open, so nobody is locked out before accounts exist
- [x] Sign up and sign in with email and password
- [ ] Sign in with Google too. It needs a Google client id and secret
- [x] Email address confirmed before first use. Forgotten password, change password, sign out
- [x] "Sign in" in the header, and an `/account` page. Both kept out of search engines
- [ ] The home page finishes a Google sign-in: Amplify always returns people there first
- [x] Ask for name and email address, and as a free choice what somebody does, their experience and their goal
- [x] Delete my account, which removes every row of that person. Download my data
- [x] A privacy page, linked from the sign-up form and a small footer
- [ ] Terms, the minimum age, and a check of the privacy page by somebody who knows the law
- [ ] Our own email sender. Amplify's shared one stops at 100 emails a day for the whole AWS account
- [x] Clear messages for a wrong password, an address in use, too many tries, and no connection

**Done when:** a new person can sign up, confirm, sign out, reset the password and delete the account on a phone, in all four test browsers.

### Phase 15: Progress that follows the learner

- [x] The browser stays the first place progress is saved, so lessons stay fast and work offline and signed out
- [x] At first sign-in, progress from this browser is added to the account, not replaced by it
- [x] Two devices: a finished lesson stays finished, the furthest step wins, and the newest visit decides where to continue
- [x] Saved at most every 30 seconds and on leaving the page, not at every step. The database can then sleep, which saves the free allowance
- [x] A fixed id for every lesson. Progress is stored by page address today, so moving Protocols to Networking left old progress behind. Carry those entries over
- [x] Signing out clears that person's progress from a shared computer

**Done when:** a lesson started on a laptop continues on a phone at the same step, and tests cover every way two devices can disagree.

### Phase 16: My learning

- [x] Answers to questions saved. Give every question a fixed id first
- [x] Bookmarks
- [x] A `/me` page: continue, finished lessons by subject, bookmarks, days in a row
- [x] Practice again: questions answered wrong come back after 1, 3 and 7 days, shown on `/me`

**Done when:** a returning learner sees what to do next without searching for it.

### Phase 17: Feedback and measuring

As much as we can learn without following people who have no account.

- [x] For every visit: where people came from, campaign, first page, browser, language, time zone, screen
- [x] What they do: pages and time on them, every step, play, live mode, own values, parts picked, answers and which one, searches and how many results, sign-in asked for, signed up, errors
- [x] Visits of people with an account are joined to it. Visits without one are not joined to each other: nothing is stored on the device, so no cookie banner is needed for it
- [x] Nothing is recorded when the browser sends the Global Privacy Control signal
- [x] Limits in the database: size of a message, events in a visit, and a stop at 500 MB, so nobody can fill it
- [x] "Report a mistake" on every step, without an account
- [x] A file of queries for the weekly numbers. No admin pages until these are not enough

**Done when:** we can name the ten most used lessons, the step where most people stop, and how many people sign up after seeing a preview.

### Phase 18: Pro

- [x] Hide the "PRO Features" link, which leads to a missing page
- [ ] `/pro` page: what it is, what it costs, what stays free
- [ ] First feature: Outage Room. A system breaks, the learner finds out why and repairs it, and gets a score
- [ ] The server checks the plan before it sends Pro content. Hiding a button is not enough: anything in the page files can be read by everyone
- [ ] `plans` table that people can read for themselves and only our server can change
- [ ] Give Pro to 5 to 10 testers by hand, before any payment exists

**Done when:** testers come back to it on their own, and a request without Pro gets nothing, also when sent by hand.

### Phase 19: Payments

- [ ] Choose the provider and open a business account with it. Approval can take time, so start this during Phase 18
- [ ] Checkout on the provider's page. Card details never touch our site
- [ ] The provider tells our server about every payment. Check its signature, and handle each message once even if it arrives twice
- [ ] Cancel, failed renewal, refund, and what happens to Pro after each
- [ ] Receipts, taxes and refund terms settled with an accountant
- [ ] Move to a paid Amplify plan, so that a used-up free allowance cannot lock out people who paid
- [ ] Practise restoring the database from a backup
- [ ] An alert when sign-in, payment messages or the database fail

**Done when:** a real payment, a cancellation and a refund each change access correctly without anyone touching the database.

---

## 9. Curriculum

Target: 142 lessons. **Bold** lessons are in the first public launch.

### Algorithms (42)

| Section | Lessons |
|---|---|
| Foundations | **Big-O**, **Recursion**, Memory and Pointers |
| Arrays | **Arrays**, **Two Pointers**, **Sliding Window**, Prefix Sums, Maximum Subarray |
| Linked lists | **Linked List**, Reverse a List, Detect a Cycle |
| Stacks and queues | **Stack**, **Queue**, Valid Parentheses, Monotonic Stack |
| Hashing | **Hash Table**, Collisions |
| Searching and sorting | **Binary Search**, Insertion Sort, **Merge Sort**, Quick Sort, Heap Sort |
| Trees | **Tree Traversal**, Binary Search Tree, Balanced Trees, Trie, Heap |
| Graphs | Graph Basics, **Breadth-First Search**, **Depth-First Search**, Topological Sort, Dijkstra, Union-Find, Minimum Spanning Tree |
| Techniques | Backtracking, N-Queens, Greedy Intervals, Dynamic Programming Basics, Knapsack, Longest Common Subsequence, Edit Distance, Bit Manipulation |

### System Design (24)

| Section | Lessons |
|---|---|
| Foundations | **How a Request Travels**, Latency and Throughput, Capacity Estimates |
| Scaling | Vertical and Horizontal, **Load Balancing**, Stateless Services, **Caching**, CDN |
| Data | SQL and NoSQL, Indexes, **Replication**, **Sharding**, Consistent Hashing, CAP, Consensus |
| Communication | API Styles, **Message Queues**, Pub/Sub |
| Reliability | Failover, Rate Limiting, Retries and Circuit Breakers |
| Whole systems | URL Shortener, News Feed, Chat |

### Protocols (16)

| Section | Lessons |
|---|---|
| Core | Ethernet and ARP, IP and Routing, NAT, TCP, UDP, ICMP |
| Everyday | DNS, DHCP, HTTP, WebSocket, Email |
| Security | TLS, SSH, VPN, Wi-Fi Security |
| Modern | QUIC and HTTP/3 |

### Electronics (18)

| Section | Lessons |
|---|---|
| Basics | Closed Loop, Volts Amps and Ohms, Series and Parallel, Breadboard, Multimeter |
| Parts | Resistor, Colour Code, Voltage Divider, Diode, LED and Resistor, Capacitor Charging, Smoothing |
| Control | Switches, Transistor as a Switch, Transistor as an Amplifier, Light Sensor |
| Digital | Logic Gates, 555 Timer |

### Cybersecurity (14)

| Section | Lessons |
|---|---|
| Passwords and logins | Password Hashing, Two-Factor Codes, Sessions, Phishing and Passkeys |
| Encryption | Public-Key Encryption, Digital Signatures, Man in the Middle |
| Attacks on websites | SQL Injection, Cross-Site Scripting, Cross-Site Request Forgery, Access Control, Supply Chain Attacks |
| Networks | Rate Limiting, Firewalls |

### AI and LLMs (21)

| Section | Lessons |
|---|---|
| Inside an LLM | Tokens, How an LLM Writes, Neural Networks, How a Model Learns, Attention, Training an LLM, Context Window |
| Giving it facts | Embeddings, Vector Search, RAG, Fine-Tuning |
| Building with it | Writing Prompts, Structured Output, AI Agents and Tool Calling, MCP, LangChain, LangGraph, Several Agents Together, Agent Memory |
| Keeping it honest | Testing AI Answers, Prompt Injection |

### AWS (7)

| Section | Lessons |
|---|---|
| Where and who | Regions and Availability Zones, IAM |
| Network and storage | VPC, S3 |
| Running programs | EC2 Auto Scaling, ECS, Lambda |

---

## 10. Quality bar for every lesson

**Teaching**
- [ ] Opens with a problem, not a definition
- [ ] One idea per step, under 60 words
- [ ] Shows the case where the idea fails or costs something
- [ ] Ends with a recap

**Accuracy**
- [ ] Facts checked against a primary source, such as an RFC, datasheet or textbook
- [ ] Algorithm output covered by a test

**Motion**
- [ ] Every movement explains something
- [ ] Next, Back and jump work from every step, including mid-animation
- [ ] Clear with reduced motion turned on

**Page**
- [ ] Works at 360 px wide and with the keyboard only
- [ ] Unique title, description and share image
- [ ] Reads well as plain text without the animation
- [ ] Meets the speed targets

---

## 11. Risks

| Risk | What we do |
|---|---|
| Lessons take longer than code | Fix the format by Phase 3; launch with 20 strong lessons |
| Four subjects at once means none finished | One subject at a time, in phase order |
| Animation is slow on phones | Test on a real phone from Phase 1; limit objects per scene |
| Too similar to the references | Own style, own wording, own examples |
| Search traffic is slow to arrive | Social clips and embeds from launch |
| Wrong technical content | Primary sources and tests |
| Electronics grows into a full simulator | Support only the parts our lessons need |
| One person sees another's data | Rules in the database itself, tested with two accounts at every change |
| Free allowance runs out and the backend pauses | Lessons and progress in the browser keep working; paid plan before the first payment |
| A database change breaks the live site | Preview first; add before use, remove only later; a copy before anything risky |
| Search visits fall, because 70% of the lessons show search engines only 3 steps | Title, introduction and first steps stay readable, and the pages say they need an account in the way Google asks for. Compare search traffic for four weeks before and after, and open more lessons if it falls |
| Steady traffic keeps the database awake and uses up the free allowance | Events are sent once a minute, not one by one. Watch the BCU-hours in the first week and move to Pro in time |
| A determined person finds hidden steps in the site's files | Accepted for free lessons: the code behind Live and own values is still public. Pro content must never be in those files |
| Learners may be children | Decide a minimum age and get the rules for consent checked before accounts open |

---

## 12. Open decisions

| Decision | Needed by | Suggested |
|---|---|---|
| Name and domain | Phase 6, ideally earlier | Short and not tied to one subject |
| Languages | Decided | English only; translations later would get their own `/es/...` URLs |
| Visual style | Decided | Painted blocks: solid colours, no outlines, sky-blue floor |
| Free or paid | Phase 9 | All lessons free, which also helps SEO |
| 3D for electronics | Decided | SVG: the trial showed no clear gain for 137 KB more |
| Ways to sign in | Phase 14 | Google, and email with password |
| Email sender | Phase 14 | Amazon SES, as everything else is on AWS |
| Minimum age | Phase 14 | Get it checked for the countries we serve |
| First Pro feature | Phase 18 | Outage Room |
| Price | Phase 18 | Ask the testers |
| Payment provider | Phase 19 | Depends on the country of the business and of the buyers |

---

## 13. Backend

Postgres, sign-in and server code from Amplify, in the same app and the same deployments as the site. No second host.

### What runs where

| Part | Where | Why |
|---|---|---|
| Open lessons, subjects, practice, share images | Made at build time, as now | Fast, good for search, and independent of the backend |
| Lessons that need an account | Our server, which checks who asks | Keeps the build small. They stay in our code and not in Postgres: their text is only 2.5 MB, the ready-made pages were the 160 MB |
| Own progress, answers, bookmarks | Browser straight to Postgres | The database checks who is asking. No server code to write |
| Usage and feedback | Browser to one database function, which has the limits in it | Works without an account, and nobody can write to the tables |
| Pro content, plans, payments | Our server code in Next.js | Must not be trusted to the browser |
| Sign-in | Amplify | Passwords are never handled by our code |

### Tables

| Table | Holds | Who can read | Who can write | Phase |
|---|---|---|---|---|
| `progress` | Person, lesson, step, furthest step, finished, time | That person | That person | 15 |
| `answers` | Person, question, right or wrong, time | That person | That person | 16 |
| `bookmarks` | Person, lesson | That person | That person | 16 |
| `profiles` | Person, what they do, experience, goal | That person | That person | 14 |
| `visits` | Where from, first page, browser, language, time zone, screen, person if signed in | That person | One database function | 17 |
| `events` | Visit, time, what happened, page, details | That person | One database function | 17 |
| `feedback` | Lesson, step, message | Us | One database function | 17 |
| `plans` | Person, plan, valid until | That person | Server | 18 |
| `pro_results` | Person, exercise, score | That person | Server | 18 |
| `payment_events` | Every message from the provider, by its own id | Us | Server | 19 |

Amplify keeps the accounts themselves. Every row that belongs to a person is deleted with the account.

### Rules

1. Tables change only through files in `migrations/`. A file that has been applied is never edited.
2. Every table gets its access rules in the same file that creates it, and a test with two accounts.
3. Add a column before the code uses it. Remove one only after no live code does. Going back to an older version of the site does not bring the database back.
4. Secrets live in Amplify, never in the code or in anything the browser receives.
5. The open lessons must work with the backend switched off. People who are signed in keep their lessons while it is down.
6. Keep only what a feature needs. No birthdays, phone numbers or addresses.

### Limits to plan for

From the Amplify pricing page and guide, December 2026.

| | Basic, $0 | Pro, $20 a month |
|---|---|---|
| Database running time | 100 BCU-hours per backend | 300 BCU-hours, shared |
| Database storage | 1 GB per backend | 10 GB |
| Not used for 7 days | Backend pauses until started by hand | Not stated |
| Allowance used up | Backend pauses | Pauses, or continues at a price if allowed |

- `preview` and production are separate databases with separate accounts, and share one allowance.
- There are no scheduled jobs and no live connections. "Practice again" is therefore worked out when the page opens, and plans end by their date.
- New pages for accounts are few. The limit on routes matters for lessons, not for this.

### Order

Phase 13 comes first. Then 14, 15 and 16 in that order, and 17 at any time. 18 needs 14, and 19 needs 18.
