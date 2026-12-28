import type { CheatSheet } from "./cheatsheets";

export const comparisons: CheatSheet[] = [
  {
    slug: "tcp-vs-udp",
    subject: "networking",
    title: "TCP vs UDP",
    seoTitle: "TCP vs UDP: The Difference, Shown Packet by Packet",
    description:
      "TCP makes sure that everything arrives, in order. UDP just sends. Compare speed, headers and uses side by side, and watch both lose a packet.",
    intro:
      "TCP numbers every byte and sends again what got lost. UDP sends each packet once and forgets it. Use TCP when nothing may be missing, and UDP when late is worse than lost.",
    cover: "/networking/tcp",
    compared: ["/networking/tcp", "/networking/udp"],
    tables: [
      {
        title: "Side by side",
        columns: ["What", "TCP", "UDP"],
        rows: [
          ["Before any data", "Three packets, one round trip", "Nothing"],
          ["A packet gets lost", "It is sent again", "Nobody is told"],
          ["Packets arrive in the wrong order", "They are put in order", "They stay as they arrive"],
          ["When the network is full", "Slows down by itself", "Does not notice"],
          ["Extra bytes on each packet", "20 to 60", "8"],
          ["One to many", "No", "Yes, broadcast and multicast"],
        ],
      },
      {
        title: "Which one to use",
        columns: ["You are building", "Use", "Because"],
        rows: [
          ["A website, email or a file download", "TCP", "One missing byte breaks the file"],
          ["A call or a live game", "UDP", "Old sound or an old position is of no use"],
          ["A short question and answer, as in DNS", "UDP", "Saying hello first would take longer than asking"],
          ["Something with its own rules for lost packets", "UDP", "QUIC, which carries HTTP/3, is built this way"],
        ],
        note: "If you are not sure, use TCP. Its rules for lost packets took decades to get right.",
      },
    ],
  },
  {
    slug: "http-vs-https",
    subject: "networking",
    title: "HTTP vs HTTPS",
    seoTitle: "HTTP vs HTTPS: What the S Really Protects",
    description:
      "HTTPS is HTTP inside an encrypted connection. See side by side what others on the network can read, what it costs, and what it does not protect.",
    intro:
      "HTTPS is the same HTTP, sent through an encrypted connection called TLS. With plain HTTP, everyone on the way can read and change the page. With HTTPS they see that you visit the site, but not what you do there.",
    cover: "/networking/tls",
    compared: ["/networking/http", "/networking/tls"],
    tables: [
      {
        title: "What others on the way can see",
        columns: ["What", "HTTP", "HTTPS"],
        rows: [
          ["The address of the server", "Yes", "Yes"],
          ["The name of the site", "Yes", "Usually yes"],
          ["Which page you open", "Yes", "No"],
          ["What you type, and your cookies", "Yes", "No"],
          ["Can they change the page?", "Yes", "No, the browser would notice"],
          ["How much is sent, and when", "Yes", "Yes, roughly"],
        ],
      },
      {
        title: "Other differences",
        columns: ["What", "HTTP", "HTTPS"],
        rows: [
          ["Usual port", "80", "443"],
          ["Proves which site it is", "No", "Yes, with a certificate"],
          ["Extra time to connect", "None", "One round trip with TLS 1.3"],
          ["Needs a certificate", "No", "Yes, and there are free ones"],
          ["In the browser", "Marked as not secure", "No warning"],
        ],
        note: "HTTPS does not say that a site is honest. A thief can get a certificate for their own site, too.",
      },
    ],
  },
  {
    slug: "array-vs-linked-list",
    subject: "algorithms",
    title: "Array vs Linked List",
    seoTitle: "Array vs Linked List: Which One Is Faster, and When",
    description:
      "An array jumps to any place at once. A linked list adds in the middle without moving anything. Compare their costs and see both at work.",
    intro:
      "An array keeps its values side by side, so it can jump to any of them. A linked list joins separate nodes, so it can add one without moving the others. In practice, start with an array.",
    cover: "/algorithms/linked-list",
    compared: ["/algorithms/arrays", "/algorithms/linked-list"],
    tables: [
      {
        title: "Side by side",
        columns: ["What", "Array", "Linked list"],
        rows: [
          ["Read the value at place i", "O(1)", "O(n)"],
          ["Find a value", "O(n), or O(log n) if sorted", "O(n)"],
          ["Add at the start", "O(n)", "O(1)"],
          ["Add at the end", "O(1), averaged", "O(1), if it remembers its end"],
          ["Add in the middle", "O(n)", "O(1), once you are there"],
          ["Extra memory", "Some free places", "An arrow for every value"],
          ["Going through all of it", "Very fast", "Slower, as nodes lie anywhere in memory"],
        ],
      },
      {
        title: "Which one to use",
        columns: ["You mostly", "Use"],
        rows: [
          ["Read by position, or go through everything", "Array"],
          ["Add and remove at the end", "Array"],
          ["Add and remove at both ends", "A ring buffer, or a linked list"],
          ["Take out or add next to a node you already hold", "Linked list"],
        ],
        note: "Finding the place in a linked list is O(n). So adding in the middle is only cheap if you are already there.",
      },
    ],
  },
  {
    slug: "stack-vs-queue",
    subject: "algorithms",
    title: "Stack vs Queue",
    seoTitle: "Stack vs Queue: The Difference in One Picture",
    description:
      "A stack gives back the latest item first, a queue the oldest. Compare how they work, what they cost and where each is used, with animations.",
    intro:
      "Both keep things until you need them. A stack hands back the latest one first, like a pile of plates. A queue hands back the oldest one first, like people at a counter.",
    cover: "/algorithms/stack",
    compared: ["/algorithms/stack", "/algorithms/queue"],
    tables: [
      {
        title: "Side by side",
        columns: ["What", "Stack", "Queue"],
        rows: [
          ["What comes out first", "The latest", "The oldest"],
          ["Also called", "LIFO: last in, first out", "FIFO: first in, first out"],
          ["Add", "Push on top, O(1)", "Join at the back, O(1)"],
          ["Remove", "Pop from the top, O(1)", "Leave from the front, O(1)"],
          ["Ends in use", "One", "Two"],
          ["In Python", "list, with append and pop", "deque, with append and popleft"],
        ],
      },
      {
        title: "Which one to use",
        columns: ["You need", "Use"],
        rows: [
          ["Undo, or the Back button", "Stack"],
          ["Matching brackets", "Stack"],
          ["To go as deep as possible first, as in depth-first search", "Stack"],
          ["Jobs in the order they arrived", "Queue"],
          ["The fewest steps from here to there, as in breadth-first search", "Queue"],
        ],
      },
    ],
  },
  {
    slug: "breadth-first-vs-depth-first-search",
    subject: "algorithms",
    title: "BFS vs DFS",
    seoTitle: "BFS vs DFS: Which Graph Search to Use",
    description:
      "Breadth-first search finds the fewest steps. Depth-first search needs less memory in wide graphs. Compare both on the same graph, step by step.",
    intro:
      "Both visit every node of a graph once. Breadth-first search takes everything one step away, then everything two steps away. Depth-first search follows one way to its end before it tries the next.",
    cover: "/algorithms/breadth-first-search",
    compared: ["/algorithms/breadth-first-search", "/algorithms/depth-first-search"],
    tables: [
      {
        title: "Side by side",
        columns: ["What", "Breadth-first", "Depth-first"],
        rows: [
          ["Order", "Nearest first", "Deepest first"],
          ["Waiting nodes are kept in", "A queue", "A stack, or by recursion"],
          ["Finds the fewest steps", "Yes, if all steps count the same", "No"],
          ["Time", "O(V + E)", "O(V + E)"],
          ["Memory is needed for", "The widest level", "The longest way"],
        ],
      },
      {
        title: "Which one to use",
        columns: ["Your question", "Use"],
        rows: [
          ["What is the shortest way, in steps?", "Breadth-first"],
          ["Which people are at most two friends away?", "Breadth-first"],
          ["Is there a cycle?", "Depth-first"],
          ["In which order must tasks be done?", "Depth-first"],
          ["Is everything connected?", "Either"],
        ],
        note: "If some steps are longer than others, neither gives the shortest way. Use Dijkstra's algorithm.",
      },
    ],
  },
  {
    slug: "replication-vs-sharding",
    subject: "system-design",
    title: "Replication vs Sharding",
    seoTitle: "Replication vs Sharding: Copy the Data or Split It",
    description:
      "Replication keeps full copies, sharding splits the data. Compare what each one helps with, what it costs, and why large systems use both.",
    intro:
      "Replication puts a full copy of the data on several machines. Sharding gives each machine a different part of it. Copies help with reading and with failures. Parts help with writing and with size.",
    cover: "/system-design/sharding",
    compared: ["/system-design/replication", "/system-design/sharding"],
    tables: [
      {
        title: "Side by side",
        columns: ["What", "Replication", "Sharding"],
        rows: [
          ["Each machine holds", "Everything", "A part"],
          ["Handles more reading", "Yes", "Yes, if questions name the key"],
          ["Handles more writing", "No, every copy must make every change", "Yes"],
          ["Holds more data", "No", "Yes"],
          ["A machine stops", "Another copy takes over", "Its part is gone until it is back"],
          ["The new difficulty", "Copies can be out of date", "Some questions must ask every machine"],
        ],
      },
      {
        title: "Which one to use",
        columns: ["Your problem", "Use"],
        rows: [
          ["Too many people reading", "Replication, and a cache"],
          ["The shop must survive a broken machine", "Replication"],
          ["Too many changes for one machine", "Sharding"],
          ["The data does not fit on one machine", "Sharding"],
          ["Several of these", "Both: split the data, then copy each part"],
        ],
        note: "Sharding is hard to undo. First try a bigger machine, a cache and replicas.",
      },
    ],
  },
  {
    slug: "series-vs-parallel",
    subject: "electronics",
    title: "Series vs Parallel",
    seoTitle: "Series vs Parallel Circuits: The Difference",
    description:
      "In series, the current is the same and the voltage is shared. In parallel, it is the other way round. Compare both with the same two lamps.",
    intro:
      "In series, parts come one after the other in a single loop. In parallel, each part has its own loop. In series the voltage is shared. In parallel the currents add up.",
    cover: "/electronics/series-and-parallel",
    compared: ["/electronics/series-and-parallel", "/electronics/voltage-divider"],
    tables: [
      {
        title: "Side by side",
        columns: ["What", "Series", "Parallel"],
        rows: [
          ["Current", "The same in every part", "Shared out, and it adds up"],
          ["Voltage", "Shared out, and it adds up", "The same for every part"],
          ["Two resistors together", "R1 + R2", "R1 × R2 / (R1 + R2)"],
          ["100 Ω and 200 Ω", "300 Ω", "66.7 Ω"],
          ["One part breaks open", "All of them stop", "The others go on"],
          ["Add one more part", "Less current", "More current from the battery"],
        ],
      },
      {
        title: "Which one to use",
        columns: ["You want", "Use"],
        rows: [
          ["Lamps in a home that work on their own", "Parallel"],
          ["A resistor that protects an LED", "Series"],
          ["A higher voltage from several batteries", "Series"],
          ["The same voltage for longer", "Parallel, with batteries that are alike"],
          ["A switch for one lamp", "Series, with that lamp"],
        ],
      },
    ],
  },
  {
    slug: "hashing-vs-encryption",
    subject: "security",
    title: "Hashing vs Encryption",
    seoTitle: "Hashing vs Encryption: The Difference",
    description:
      "Encryption can be undone with a key, a hash cannot be undone at all. Compare what each is for, and why passwords must be hashed.",
    intro:
      "Encryption hides a text so that somebody with the key can read it again. Hashing makes a short fingerprint, and there is no way back. Encrypt what you need to read later. Hash what you only need to recognise.",
    cover: "/security/password-hashing",
    compared: ["/security/password-hashing", "/security/public-key-encryption"],
    tables: [
      {
        title: "Side by side",
        columns: ["What", "Hashing", "Encryption"],
        rows: [
          ["Can you get the text back?", "No", "Yes, with the key"],
          ["Needs a key", "No", "Yes"],
          ["Length of the result", "Always the same", "Grows with the text"],
          ["Same text, same result?", "Yes. That is why passwords get a salt", "No, if it is done right"],
          ["Shows changes", "Yes, if you got the hash in a safe way", "Only some methods, such as AES-GCM"],
          ["Examples", "SHA-256, Argon2id", "AES, RSA, ChaCha20"],
        ],
      },
      {
        title: "Which one to use",
        columns: ["You want to", "Use"],
        rows: [
          ["Store passwords", "A slow hash with a salt, such as Argon2id"],
          ["Send a message that only Ben can read", "Encryption"],
          ["Store a phone number you must call later", "Encryption"],
          ["Check that a download is complete", "A hash, such as SHA-256"],
          ["Prove who made a file", "A signature, which uses both ideas"],
        ],
        note: "Base64 is neither of the two. It only writes bytes as letters, and anyone can read them back.",
      },
    ],
  },
  {
    slug: "symmetric-vs-public-key-encryption",
    subject: "security",
    title: "Symmetric vs Public-Key",
    seoTitle: "Symmetric vs Asymmetric Encryption Compared",
    description:
      "One shared key is fast but hard to hand over. Two keys solve that but are slow. See how they differ, and why HTTPS uses both ideas together.",
    intro:
      "Symmetric encryption uses one key for locking and opening. Public-key encryption, also called asymmetric, has one key for each. The first is fast, the second lets strangers start. Real systems use both together.",
    cover: "/security/public-key-encryption",
    compared: ["/security/public-key-encryption", "/networking/tls"],
    tables: [
      {
        title: "Side by side",
        columns: ["What", "Symmetric", "Public-key"],
        rows: [
          ["Keys", "One, and both sides have it", "Two: one is public, one is private"],
          ["Getting the key to the other side", "The hard part", "Easy, it may be seen"],
          ["Speed", "Very fast", "Slow"],
          ["Usual length of a key", "128 or 256 bits", "2,048 bits or more for RSA, 256 for elliptic curves"],
          ["Can it sign?", "No, both sides have the same key", "Yes, with the private key"],
          ["Examples", "AES, ChaCha20", "RSA, elliptic curves"],
        ],
      },
      {
        title: "Which one to use",
        columns: ["You want to", "Use"],
        rows: [
          ["Lock the disk of your laptop", "Symmetric"],
          ["Agree on a key with a stranger", "Public-key"],
          ["Send a film in secret", "Both: a public key for the small key, that one for the film"],
          ["Prove that an update is genuine", "Public-key, as a signature"],
        ],
      },
    ],
  },
  {
    slug: "langchain-vs-langgraph",
    subject: "ai",
    title: "LangChain vs LangGraph",
    seoTitle: "LangChain vs LangGraph: Which One Do You Need?",
    description:
      "LangChain gives you a ready-made agent. LangGraph lets you draw the steps yourself. Compare what each is for, and see why many programs use both.",
    intro:
      "Both come from the same company and work together. LangChain has ready-made parts: models, tools and a finished agent loop. LangGraph is the engine below, on which you build your own order of steps. The agent of LangChain runs on LangGraph too.",
    cover: "/ai/langgraph",
    compared: ["/ai/langchain", "/ai/langgraph"],
    tables: [
      {
        title: "Side by side",
        columns: ["What", "LangChain", "LangGraph"],
        rows: [
          ["You write", "Tools and a prompt", "Nodes, edges and a state"],
          ["Who chooses the next step", "The LLM", "Your edges, which may ask an LLM"],
          ["First agent", "A few lines", "Some more lines"],
          ["Models of many providers", "Yes, that is its job", "Bring your own, or use LangChain"],
          ["Pause for a person", "With middleware", "With interrupt, at any place"],
          ["Goes on after a crash", "With a checkpointer", "With a checkpointer"],
          ["Works without the other", "No, it runs on LangGraph", "Yes"],
        ],
        note: "Checked with LangChain 1.7 and LangGraph 1.3. Both change often.",
      },
      {
        title: "Which one to use",
        columns: ["You want", "Use"],
        rows: [
          ["A chatbot with a few tools", "LangChain"],
          ["To change between providers easily", "LangChain"],
          ["A check that can never be skipped", "LangGraph"],
          ["Fixed steps, with an LLM in some of them", "LangGraph"],
          ["An agent as one step of a larger process", "Both"],
          ["One question to one model", "Neither, use the provider's library"],
        ],
      },
    ],
  },
];
