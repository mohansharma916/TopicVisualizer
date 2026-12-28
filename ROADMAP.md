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

---

## 1. Product

**For:** students, interview candidates and self-taught developers who understand things better by seeing them move.

**Promise:** open a lesson and understand one idea in 5 to 10 minutes, with no account.

**What a lesson is:** 6 to 12 steps. Each step has one picture, one short explanation and one idea. The learner moves at their own pace, forwards or backwards.

**Not building at launch:** accounts, payments, comments, a CMS, an AI tutor, a mobile app.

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
- [ ] Accounts, only if people ask to sync progress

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

---

## 12. Open decisions

| Decision | Needed by | Suggested |
|---|---|---|
| Name and domain | Phase 6, ideally earlier | Short and not tied to one subject |
| Languages | Decided | English only; translations later would get their own `/es/...` URLs |
| Visual style | Decided | Painted blocks: solid colours, no outlines, sky-blue floor |
| Free or paid | Phase 9 | All lessons free, which also helps SEO |
| 3D for electronics | Decided | SVG: the trial showed no clear gain for 137 KB more |
