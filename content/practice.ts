import type { Question, Subject } from "@/lib/lesson";

export type Practice = {
  subject: Subject;
  seoTitle: string;
  description: string;
  intro: string;
  /** Each with the address of the lesson that explains it. */
  questions: (Question & { lesson: string })[];
  /** Larger tasks to think about, with a worked solution. */
  challenges: { title: string; task: string; /** Code that belongs to the task. */ given?: string; solution: string[]; code?: string; lesson: string }[];
};

export const practicePath = ({ subject }: Pick<Practice, "subject">) => `/practice/${subject}`;

export const practices: Practice[] = [
  {
    subject: "algorithms",
    seoTitle: "Algorithms Practice: Questions and Challenges",
    description:
      "Test yourself on Big-O, searching, sorting, heaps, trees and graphs. Quick questions with reasons, and three coding challenges with solutions.",
    intro: "Fourteen quick questions, then three challenges to solve on paper or in your editor. Every one names the lesson that helps.",
    questions: [
      {
        ask: "You look up one name among a million sorted names. How many does binary search read, at most?",
        options: ["20", "1,000", "500,000"],
        answer: 0,
        why: "Each look halves what is left, and 20 halvings are enough for a little over a million.",
        lesson: "/algorithms/binary-search",
      },
      {
        ask: "An editor must check that every bracket is closed in the right order. What does it need?",
        options: ["A queue", "A stack", "A hash table"],
        answer: 1,
        why: "A closing bracket must match the latest one still open, and that is the one on top.",
        lesson: "/algorithms/stack",
      },
      {
        ask: "A loop goes through n items. Inside it, a second loop goes through all n again. What does that cost?",
        options: ["O(n)", "O(n log n)", "O(n²)"],
        answer: 2,
        why: "The inner loop takes n steps, and it runs n times.",
        lesson: "/algorithms/big-o",
      },
      {
        ask: "You want to know how often each word occurs in a book. What do you use?",
        options: ["A hash table", "A linked list", "A stack"],
        answer: 0,
        why: "It finds the count for a word in one step, on average. A list would have to be searched for every word.",
        lesson: "/algorithms/hash-table",
      },
      {
        ask: "A travel app should find the way with the fewest stops. Which search finds it?",
        options: ["Depth-first search", "Binary search", "Breadth-first search"],
        answer: 2,
        why: "It reaches everything one stop away before anything two stops away.",
        lesson: "/algorithms/breadth-first-search",
      },
      {
        ask: "A list is sorted. Which two of its numbers add up to 100? What is the cheapest way to find out?",
        options: ["Try every pair", "Two pointers", "Sort it first with merge sort"],
        answer: 1,
        why: "It is sorted already, so each sum rules out one number. That is O(n).",
        lesson: "/algorithms/two-pointers",
      },
      {
        ask: "A hospital always calls the most urgent patient, and new ones keep arriving. What fits best?",
        options: ["A heap", "A queue", "An array, sorted again each time"],
        answer: 0,
        why: "It gives the most urgent in O(log n), and takes in a new patient just as quickly. A queue would call whoever came first.",
        lesson: "/algorithms/heap",
      },
      {
        ask: "A list of a million is in order, except for the last three entries. Which sort has the least to do?",
        options: ["Heap sort", "Quick sort with the last number as pivot", "Insertion sort"],
        answer: 2,
        why: "Nearly every number is looked at once and stays. Only the three must travel, at most a million places each.",
        lesson: "/algorithms/insertion-sort",
      },
      {
        ask: "You know the sales of each day for ten years. People ask all day for the sum between two dates. What helps?",
        options: ["Sorting the days", "Running totals", "A stack"],
        answer: 1,
        why: "The total at the end minus the total before the start gives any sum with two reads.",
        lesson: "/algorithms/prefix-sums",
      },
      {
        ask: "You add 1, 2, 3 and so on up to 1,000 to a plain binary search tree, in this order. How many looks can a search take?",
        options: ["10", "About 32", "1,000"],
        answer: 2,
        why: "Each number hangs to the right of the last, so the tree is a line. A balanced tree would need 10.",
        lesson: "/algorithms/binary-search-tree",
      },
      {
        ask: "A map gives the minutes for each road. You want the fastest way to the airport. What finds it?",
        options: ["Breadth-first search", "Dijkstra's algorithm", "Topological sort"],
        answer: 1,
        why: "The roads take different times. Breadth-first search would only count roads, and miss a way with more of them that is faster.",
        lesson: "/algorithms/dijkstra",
      },
      {
        ask: "A program installs packages. Each may need others to be there first. How does it find an order?",
        options: ["Topological sort", "Merge sort by name", "Smallest package first"],
        answer: 0,
        why: "It always takes a package that waits for nothing. If packages need each other in a circle, it notices that too.",
        lesson: "/algorithms/topological-sort",
      },
      {
        ask: "Ten towns must be joined by cables so that each can reach every other. How many cables does the cheapest network have?",
        options: ["9", "10", "45"],
        answer: 0,
        why: "Each cable joins two groups into one, so 9 make one group out of 10. One more would only close a loop.",
        lesson: "/algorithms/minimum-spanning-tree",
      },
      {
        ask: "A search box should suggest all products that begin with the letters typed so far. What fits best?",
        options: ["A hash table", "A heap", "A trie"],
        answer: 2,
        why: "All words with the same beginning hang below one node. A hash table would have to go through every product.",
        lesson: "/algorithms/trie",
      },
    ],
    challenges: [
      {
        title: "The longest part without a repeat",
        task: "Given a word, find how long its longest part is in which no letter comes twice. For “abcabcbb” the answer is 3. Can you do it in one pass?",
        solution: [
          "Slide a window over the word. Its right end takes in one new letter at a time. Remember where you last saw each letter.",
          "If the new letter is already in the window, move the left end to just after its last place. The longest window you ever had is the answer. Each letter is looked at once, so it takes O(n).",
        ],
        code: `def longest(word):
    last_seen = {}
    start = best = 0
    for i, letter in enumerate(word):
        if last_seen.get(letter, -1) >= start:
            start = last_seen[letter] + 1
        last_seen[letter] = i
        best = max(best, i - start + 1)
    return best`,
        lesson: "/algorithms/sliding-window",
      },
      {
        title: "Turn a linked list around",
        task: "The list 5 → 12 → 23 should become 23 → 12 → 5. You may change arrows, but not copy the list. What must you write down before you change an arrow?",
        solution: [
          "Go through the list and point each node at the one before it. As soon as you change its arrow, the way to the rest is gone. So write down the next node first.",
          "At the end, the node you visited last is the new head. It takes O(n) time and O(1) extra memory.",
        ],
        code: `def turn_around(head):
    previous = None
    while head:
        rest = head.next
        head.next = previous
        previous, head = head, rest
    return previous`,
        lesson: "/algorithms/linked-list",
      },
      {
        title: "Count the islands",
        task: "A map is a grid of 1 for land and 0 for water. Pieces of land that touch at a side belong to one island. How many islands are there?",
        solution: [
          "The grid is a graph: each piece of land is a node, joined to the land beside it. Go through all squares. Whenever you find land you have not visited, that is a new island. Then visit all of it, so that it is not counted again.",
          "Depth-first and breadth-first search both work. Every square is looked at a fixed number of times, so the time is O(rows × columns).",
        ],
        code: `def islands(grid):
    seen, count = set(), 0
    for r, row in enumerate(grid):
        for c, land in enumerate(row):
            if not land or (r, c) in seen:
                continue
            count += 1
            stack = [(r, c)]
            while stack:
                y, x = stack.pop()
                inside = 0 <= y < len(grid) and 0 <= x < len(row)
                if not inside or not grid[y][x] or (y, x) in seen:
                    continue
                seen.add((y, x))
                stack += [(y+1, x), (y-1, x), (y, x+1), (y, x-1)]
    return count`,
        lesson: "/algorithms/depth-first-search",
      },
    ],
  },
  {
    subject: "system-design",
    seoTitle: "System Design Practice: Questions and Challenges",
    description:
      "Practise system design with quick estimates and three small design tasks: a link shortener, the last ticket and a sale at noon. With solutions.",
    intro: "Six quick questions, then three small designs. There is rarely one right answer in system design, so compare your reasons and not only your result.",
    questions: [
      {
        ask: "A page needs three round trips of 100 ms each, and 50 ms of work on the server. How long does it take?",
        options: ["150 ms", "350 ms", "450 ms"],
        answer: 1,
        why: "3 × 100 ms + 50 ms. A server twice as fast would save only 25 ms.",
        lesson: "/system-design/how-a-request-travels",
      },
      {
        ask: "A cache answers 95% of all requests in 1 ms. The others take 101 ms. What is the average?",
        options: ["6 ms", "51 ms", "96 ms"],
        answer: 0,
        why: "0.95 × 1 + 0.05 × 101 = 6. The few misses still make up most of it.",
        lesson: "/system-design/caching",
      },
      {
        ask: "Three servers can answer 500 requests a second each. How many may arrive, if one server must be able to stop?",
        options: ["500", "1,500", "1,000"],
        answer: 2,
        why: "The two that are left can answer 1,000 between them.",
        lesson: "/system-design/load-balancing",
      },
      {
        ask: "You change your name on a site, and the next page shows the old one. A minute later it is right. What happened?",
        options: ["The change was lost and found again", "You read from a copy that was behind", "The site was sharded"],
        answer: 1,
        why: "A replica, or a cache, had not received the change yet.",
        lesson: "/system-design/replication",
      },
      {
        ask: "Making a video smaller takes two minutes. Where does this work belong?",
        options: ["In a queue, for a worker", "In the request, while the user waits", "In the cache"],
        answer: 0,
        why: "Tell the user that it has started. A worker does it at its own pace.",
        lesson: "/system-design/message-queues",
      },
      {
        ask: "A chat app splits its messages over many machines. By what, so that opening a chat asks only one of them?",
        options: ["By date", "By sender", "By chat"],
        answer: 2,
        why: "All messages of one chat then live together. By date, today's machine would also get all the new ones.",
        lesson: "/system-design/sharding",
      },
    ],
    challenges: [
      {
        title: "Plan a link shortener",
        task: "People turn long addresses into short ones. There are 100 million new links a month, and each is opened 100 times on average. How many requests a second is that? How much must you store in five years, at 500 bytes a link? What would you build?",
        solution: [
          "A month has about 2.6 million seconds. So there are about 39 new links a second, and 3,900 openings. Plan for a peak several times higher. Five years make 6 billion links, or 3 TB.",
          "Almost all of the work is reading, and links hardly ever change. So a cache in front of the database answers most requests. A replica takes over if the primary stops. 3 TB still fits on one machine. If not, split by the short code, because that is what you look up.",
          "Six characters from a to z, A to Z and 0 to 9 give 57 billion codes, which is enough. Make them random, or people can guess each other's links.",
        ],
        lesson: "/system-design/caching",
      },
      {
        title: "The last ticket",
        task: "One ticket is left. Two people press “buy” in the same moment, and reach two different servers. Both servers look: one ticket is free. How do you make sure that it is sold only once?",
        solution: [
          "Looking first and writing later is the mistake, because something can happen in between. Let the database do both in one step, on the primary: mark the ticket as sold, but only if it is still free.",
          "Then check how many rows were changed. One means that you have it, none means that somebody was faster. A cache or replica may show how many tickets are left, but must never decide.",
        ],
        code: `UPDATE tickets SET buyer = 'Ann'
WHERE id = 7 AND buyer IS NULL;`,
        lesson: "/system-design/replication",
      },
      {
        title: "A sale at noon",
        task: "Your shop usually gets 200 requests a second. At noon a sale starts, with 5,000 a second for ten minutes. One server can answer 250. What do you prepare?",
        solution: [
          "5,000 divided by 250 is 20 servers, and a few more in case some fail. Start them before noon: new servers take minutes to be ready, and the rush is over in ten.",
          "Then make each request cheaper. Everybody looks at the same few products, so a cache answers most of them. Receipts and statistics go into a queue and can wait.",
          "Look at the database as well. More servers mean more questions for it, and it is often what gives up first. Try it all with artificial customers a few days before.",
        ],
        lesson: "/system-design/load-balancing",
      },
    ],
  },
  {
    subject: "networking",
    seoTitle: "Networking Practice: Questions and Challenges",
    description:
      "Test yourself on DNS, TCP, UDP, HTTP, TLS and DHCP. Quick questions with reasons, and three tasks: count trips, find a fault, read raw bytes.",
    intro: "Six quick questions, then three tasks that network people meet for real. Every one names the lesson that helps.",
    questions: [
      {
        ask: "You open a website for the first time. What does your phone send first?",
        options: ["A request for the page", "A question for the address", "A hello to the website"],
        answer: 1,
        why: "Without an address it does not know where to send anything. That is the job of DNS.",
        lesson: "/networking/dns",
      },
      {
        ask: "Bytes 2001 to 2500 of a TCP connection arrive, with no gap before them. Which number does the receiver send back?",
        options: ["2001", "2500", "2501"],
        answer: 2,
        why: "TCP names the next byte it expects.",
        lesson: "/networking/tcp",
      },
      {
        ask: "A game sends your position 30 times a second. One packet gets lost. What is best?",
        options: ["Go on with the next one", "Send it again", "Wait for it"],
        answer: 0,
        why: "A thirtieth of a second later there is a newer position, and the old one is of no use.",
        lesson: "/networking/udp",
      },
      {
        ask: "A site answers with the number 503. Where is the problem?",
        options: ["In the address you typed", "At the server", "In your Wi-Fi"],
        answer: 1,
        why: "Numbers that start with 5 mean that the server could not do its job. 503 usually means that it is too busy, or being repaired.",
        lesson: "/networking/http",
      },
      {
        ask: "The browser shows no warning, and the address starts with https. What do you know for sure?",
        options: ["The shop is honest", "The site has no viruses", "You are connected in private to the site in the address bar"],
        answer: 2,
        why: "So read the name carefully. Thieves can have certificates for their own sites, too.",
        lesson: "/networking/tls",
      },
      {
        ask: "A laptop has no internet, and shows 169.254.10.7 as its address. What did not work?",
        options: ["DHCP", "DNS", "HTTP"],
        answer: 0,
        why: "When nobody offers an address, many devices pick one that starts with 169.254 themselves. It works only nearby.",
        lesson: "/networking/dhcp",
      },
    ],
    challenges: [
      {
        title: "Count the trips",
        task: "A round trip to a server takes 80 ms, and the DNS answer 20 ms. You open an https page for the first time. When does the first byte of the page arrive, if the server needs no time? And for a second page, right after?",
        solution: [
          "DNS 20 ms, TCP hello 80 ms, TLS 1.3 80 ms, request and answer 80 ms. Together that is 260 ms.",
          "For the second page the address is known and the connection is open. Only the request is left: 80 ms. HTTP/3 says hello and sets up encryption in one trip, so its first page would take 180 ms.",
        ],
        lesson: "/networking/tls",
      },
      {
        title: "The site does not open",
        task: "“The internet is broken,” says a friend. One site does not open, others do. In which order do you check, and what does each check tell you?",
        solution: [
          "Other sites work, so the address from DHCP, the router and the provider are fine. Go on from there, one layer at a time.",
          "First ask for the name. No address means a DNS problem. Then see whether the server accepts a connection on port 443. If not, the server or a firewall is the reason. Then look at the certificate and at the number in the answer. 4 at the front points to the request, 5 to the server.",
          "The second command shows all of these steps, one after the other.",
        ],
        code: `nslookup shop.example
curl -v https://shop.example/`,
        lesson: "/networking/http",
      },
      {
        title: "Read these bytes",
        task: "This is the whole header of a UDP packet: d4 31 00 35 00 28 5b 1c. Which program is it for, and how many bytes of data follow?",
        solution: [
          "There are four fields of two bytes. d4 31 is the port it comes from: 54321. 00 35 is the port it goes to: 53. That is DNS, so this is most likely a question for an address.",
          "00 28 is the length, 40 bytes. It includes the header itself, so 32 bytes of data follow. The last two bytes are the checksum.",
        ],
        lesson: "/networking/udp",
      },
    ],
  },
  {
    subject: "electronics",
    seoTitle: "Electronics Practice: Questions and Circuit Tasks",
    description:
      "Practise Ohm's law, LEDs, series and parallel, capacitors and transistors. Quick calculations with reasons, and three small circuits to design.",
    intro: "Six quick calculations, then three small circuits to design. Work in volts, amps and ohms, and check your result in a lesson.",
    questions: [
      {
        ask: "12 V are across a resistor of 240 Ω. How much current flows?",
        options: ["50 mA", "20 mA", "2.9 A"],
        answer: 0,
        why: "12 divided by 240 is 0.05 A.",
        lesson: "/electronics/ohms-law",
      },
      {
        ask: "Two resistors of 1 kΩ lie side by side. What are they together?",
        options: ["2 kΩ", "1 kΩ", "500 Ω"],
        answer: 2,
        why: "There are two equal ways, so it is twice as easy to get through.",
        lesson: "/electronics/series-and-parallel",
      },
      {
        ask: "One lamp of an old string of lights breaks, and all go dark. How are they connected?",
        options: ["In parallel", "In series"],
        answer: 1,
        why: "There is only one loop, and the broken lamp is a gap in it.",
        lesson: "/electronics/series-and-parallel",
      },
      {
        ask: "A red LED takes 2 V. You have 5 V and want 10 mA. Which resistor?",
        options: ["200 Ω", "300 Ω", "500 Ω"],
        answer: 1,
        why: "3 V are left for the resistor, and 3 divided by 0.01 is 300.",
        lesson: "/electronics/led-and-resistor",
      },
      {
        ask: "47 kΩ and 10 µF. After what time is the capacitor 63% full?",
        options: ["4.7 s", "47 s", "0.47 s"],
        answer: 2,
        why: "R × C is 47,000 × 0.00001.",
        lesson: "/electronics/capacitor-charging",
      },
      {
        ask: "A motor needs 500 mA. The transistor multiplies by 100. How much does its base need, at the very least?",
        options: ["5 mA", "0.5 mA", "50 mA"],
        answer: 0,
        why: "500 divided by 100. In a real circuit, give it about three times as much.",
        lesson: "/electronics/transistor-switch",
      },
    ],
    challenges: [
      {
        title: "Three LEDs, one battery",
        task: "You have a 9 V battery and three red LEDs that take 2 V each. Each should get 15 mA. How do you connect them, and with which resistors? Which way makes the battery last longer?",
        solution: [
          "All in one loop: the LEDs take 6 V, so 3 V are left. 3 divided by 0.015 is 200 Ω, and one resistor is enough. The battery gives 15 mA.",
          "Side by side, each LED needs a resistor of its own: 7 divided by 0.015 is 467 Ω, so take 470 Ω. The battery gives 45 mA and is empty three times as fast. But if one LED breaks, the others stay on.",
          "Do not put LEDs side by side with one shared resistor. No two are exactly alike, and one would take most of the current.",
        ],
        lesson: "/electronics/led-and-resistor",
      },
      {
        title: "A lamp that turns on in the dark",
        task: "You have a light sensor, a part whose resistance is small in bright light and large in the dark. How do you make an LED turn on by itself when it gets dark?",
        solution: [
          "Build a voltage divider with an ordinary resistor on top and the sensor below. In bright light the sensor is small, and so is its share. In the dark its share rises.",
          "Lead the middle to the base of a transistor, which switches the LED and its resistor. Above about 0.7 V it opens. The upper resistor also limits the current into the base, and its size sets how dark it must be.",
        ],
        lesson: "/electronics/voltage-divider",
      },
      {
        title: "How long does the battery last?",
        task: "A 9 V battery holds about 500 mAh, so it can give 500 mA for one hour. How long can it run an LED with 15 mA? And a voltage divider of 10 kΩ and 5 kΩ that nobody uses?",
        solution: [
          "500 divided by 15 is about 33 hours, a day and a half.",
          "The divider lets 9 V divided by 15 kΩ flow, which is 0.6 mA. 500 divided by 0.6 is 833 hours. After 35 days the battery is empty, although nothing ever happened. This is why devices switch such parts off when they are not needed.",
        ],
        lesson: "/electronics/ohms-law",
      },
    ],
  },
  {
    subject: "security",
    seoTitle: "Cybersecurity Practice: Questions and Challenges",
    description:
      "Test yourself on logins, encryption, phishing, access control and attacks on websites. Quick questions with reasons, and three tasks for defenders.",
    intro: "Eleven quick questions, then three tasks from the side of the defender: find the holes in a login, judge a message, and plan a safe way back in.",
    questions: [
      {
        ask: "You click “forgot my password”, and a site sends you your old one. What does this tell you?",
        options: ["The site stores passwords readable", "The site has a very good memory", "Your password was weak"],
        answer: 0,
        why: "From a proper hash, nobody can get the password back, not even the site. Never use that password again.",
        lesson: "/security/password-hashing",
      },
      {
        ask: "Two people have the same password, but the stored fingerprints differ. Why?",
        options: ["One of them is wrong", "Each has a different salt", "The hash function is random"],
        answer: 1,
        why: "The salt is mixed in before the fingerprint is made, and it is different for everyone.",
        lesson: "/security/password-hashing",
      },
      {
        ask: "You search a shop for O'Neil, and get a database error. What is probably wrong?",
        options: ["The shop has no such product", "The database is too busy", "Your text is glued into a command"],
        answer: 2,
        why: "The quote in the name ended the value. The same hole lets an attacker add commands.",
        lesson: "/security/sql-injection",
      },
      {
        ask: "You want to send Ben a secret. Which key do you lock it with?",
        options: ["Your private key", "Ben's public key", "Ben's private key"],
        answer: 1,
        why: "Then only his private key opens it, and he has never given that to anyone.",
        lesson: "/security/public-key-encryption",
      },
      {
        ask: "Somebody writes <b>hi</b> in a comment, and the page shows hi in bold. Is that a problem?",
        options: ["Yes, the page obeys what visitors write", "No, it only looks nicer"],
        answer: 0,
        why: "If <b> works, <script> may work too. The comment should have appeared just as it was typed.",
        lesson: "/security/cross-site-scripting",
      },
      {
        ask: "On a site, opening the link /delete?photo=7 deletes a photo. What can another site do?",
        options: ["Nothing, it does not know your password", "Read all your photos", "Delete your photo when you visit it"],
        answer: 2,
        why: "It only has to lead your browser to that link. The browser adds your cookie by itself.",
        lesson: "/security/cross-site-request-forgery",
      },
      {
        ask: "You change your password because somebody was in your account. They are still in. Why?",
        options: ["They guessed the new one", "Their session goes on", "The change needs a day"],
        answer: 1,
        why: "The password is only asked at the login. The site should have ended all other sessions.",
        lesson: "/security/sessions",
      },
      {
        ask: "Your password manager offers nothing on the page of your bank today. What do you do?",
        options: ["Copy the password in by hand", "Look at the site's name in the address", "Turn the manager off and on"],
        answer: 1,
        why: "It compares the name of the site. Perhaps this is not your bank.",
        lesson: "/security/phishing-and-passkeys",
      },
      {
        ask: "On a café's Wi-Fi, your browser warns that a certificate is not right. The page is encrypted anyway. Go on?",
        options: ["No, you may be sharing the key with a stranger", "Yes, encrypted is encrypted"],
        answer: 0,
        why: "Encryption keeps others out. It does not say who is at the other end.",
        lesson: "/security/man-in-the-middle",
      },
      {
        ask: "A page shows your invoice at /invoice?id=88. You try 89, and see somebody else's. What is missing?",
        options: ["A longer number", "A login", "A check of whose invoice it is"],
        answer: 2,
        why: "The site knows who you are, but never asks if invoice 89 is yours.",
        lesson: "/security/access-control",
      },
      {
        ask: "Your server has a good firewall that only allows port 443. Can your website still be attacked?",
        options: ["Yes, through port 443", "No, everything else is closed"],
        answer: 0,
        why: "Attacks on the website come in through the same door as its visitors.",
        lesson: "/security/firewalls",
      },
    ],
    challenges: [
      {
        title: "Review this login",
        task: "A friend shows you the login of a new shop, and asks if it is safe. There are at least five holes in these lines. Which ones do you find?",
        given: `@app.get("/login")
def login(name, password):
    user = db.execute(
        f"SELECT * FROM users WHERE name = '{name}' "
        f"AND password = '{password}'").fetchone()
    if user:
        return f"<h1>Welcome {name}</h1>"
    return f"<p>Wrong password for {name}</p>"`,
        solution: [
          "It is a GET request, so the password stands in the address. From there it gets into the browser's history and into log files. Use POST.",
          "Name and password are glued into the SQL command. Whoever types ' OR '1'='1 is let in. Send them as separate values.",
          "The password is compared inside the database, so it is stored readable. Store a salt and a slow hash.",
          "The name goes into the page without escaping, so a link with a script in the name runs it. Escape it.",
          "Nothing counts wrong tries, so a program can guess for ever. Add a limit. And even then, one second factor would protect people whose password is known.",
        ],
        lesson: "/security/sql-injection",
      },
      {
        title: "A message from your bank",
        task: "You get a text message: “Your account is blocked! Confirm within 2 hours: https://yourbank.example.login-check.test/confirm”. What do you check, and what do you do?",
        solution: [
          "Read the name of a site from its end, up to the first single slash. Here it ends in login-check.test. That is the site, and whoever owns it can put anything in front, also the name of your bank.",
          "The hurry is a sign as well. It should stop you from thinking.",
          "Do not follow the link, and do not answer. Open your bank as you always do, or call the number on your card. A password manager or a passkey helps too: neither offers anything on a site with another name.",
        ],
        lesson: "/security/phishing-and-passkeys",
      },
      {
        title: "Plan “forgot my password”",
        task: "Your site needs a way back in for people who forgot their password. It must not become a way in for others. What do you send, what do you store, and what do you answer?",
        solution: [
          "Send a link with a long random number to the address you already know. It works once, and only for a short time, such as an hour. Never send a password.",
          "Store only a fingerprint of that number. If somebody steals the table, the links in it are useless. Here a fast hash is fine, because nobody can guess a long random number.",
          "Always answer the same: “If we know this address, we have sent a message.” Otherwise anyone can find out who is a customer. Limit how often it can be used, and after a change, log out all other devices.",
        ],
        lesson: "/security/rate-limiting",
      },
    ],
  },
  {
    subject: "ai",
    seoTitle: "AI and LLM Practice: Questions and Challenges",
    description:
      "Test yourself on tokens, training, prompts, RAG, agents, memory, MCP, LangChain and LangGraph. Quick questions with reasons, and three tasks.",
    intro: "Twenty-three quick questions, then three tasks: work out what a chatbot costs, find the holes in an agent, and repair one that gives wrong answers.",
    questions: [
      {
        ask: "An LLM gets the letters of a long word wrong. What is the most likely reason?",
        options: ["The temperature is too low", "It sees tokens, not letters", "The word is in no dictionary"],
        answer: 1,
        why: "The word reaches it as a few numbers. How each piece is spelled is not part of them.",
        lesson: "/ai/tokens",
      },
      {
        ask: "Your text costs twice as much in one language as in another, though it says the same. Why?",
        options: ["Some languages are cut into more tokens", "Translations are charged extra", "Longer words always cost more"],
        answer: 0,
        why: "You pay for each token. Languages that were rare when the list was learned are cut into smaller pieces.",
        lesson: "/ai/tokens",
      },
      {
        ask: "You set the temperature to 0. What can you count on?",
        options: ["The answer is true", "The answer is short", "It takes the likeliest token each time"],
        answer: 2,
        why: "If the likeliest answer is wrong, you now get it wrong every time. Temperature changes the dice, not the knowledge.",
        lesson: "/ai/how-an-llm-writes",
      },
      {
        ask: "Where does a neural network keep what it knows?",
        options: ["In a table of examples", "In its weights", "In its program code"],
        answer: 1,
        why: "The program only multiplies, adds and bends. With other weights, the same program does something else.",
        lesson: "/ai/neural-networks",
      },
      {
        ask: "While a model learns, its loss grows with every step. What do you try first?",
        options: ["A smaller learning rate", "More steps", "A larger learning rate"],
        answer: 0,
        why: "It probably jumps across the valley. Smaller steps let it go down instead.",
        lesson: "/ai/how-a-model-learns",
      },
      {
        ask: "“The trophy is too big for the case, because it is huge.” How does a model work out what “it” is?",
        options: ["The nearest noun always wins", "It compares “it” with all the words before", "It looks the word up"],
        answer: 1,
        why: "That is attention. The words that fit best get the largest share, near or far.",
        lesson: "/ai/attention",
      },
      {
        ask: "After a long chat, the assistant ignores what you said at the start. Why?",
        options: ["It has got tired", "The first messages are no longer sent", "You typed too fast"],
        answer: 1,
        why: "They no longer fit in the context window. Say important things again, or start a new chat.",
        lesson: "/ai/context-window",
      },
      {
        ask: "Your search by meaning finds “We don't ship to Norway” for the question “Do you ship to Norway?”. Is it broken?",
        options: ["Yes, it says the opposite", "No, it is about the same thing", "Yes, the words differ"],
        answer: 1,
        why: "Embeddings bring texts on the same topic. This one even holds the answer. Reading it is the job of the LLM.",
        lesson: "/ai/embeddings",
      },
      {
        ask: "You change to a new embedding model. What about the texts you have stored?",
        options: ["Nothing, numbers are numbers", "Round the numbers", "Embed them all again"],
        answer: 2,
        why: "Each model draws its own map. A place on one means nothing on the other.",
        lesson: "/ai/embeddings",
      },
      {
        ask: "The prices in your shop change every day. How should a chatbot know them?",
        options: ["Look them up for each question", "Train the model every night", "Tell it to be careful"],
        answer: 0,
        why: "Found and sent along, the price is always today's. Training is slow and dear, and facts don't stick reliably.",
        lesson: "/ai/retrieval-augmented-generation",
      },
      {
        ask: "An LLM writes: delete_file(\"plan.txt\"). What has happened to the file?",
        options: ["It is gone", "Nothing yet", "It is in the bin"],
        answer: 1,
        why: "The LLM wrote a request. Your program can run it, refuse it, or ask a person first.",
        lesson: "/ai/ai-agents",
      },
      {
        ask: "Four apps should each use five tools. How many pieces do you build, without and with MCP?",
        options: ["20 and 9", "9 and 20", "20 and 20"],
        answer: 0,
        why: "Without it, each pair needs its own: 4 × 5. With it, each side learns one language: 4 + 5.",
        lesson: "/ai/model-context-protocol",
      },
      {
        ask: "Your assistant reads web pages. Which protection still holds when the LLM has been tricked?",
        options: ["The rule “never obey a page”", "A kind but firm prompt", "It has no tool that sends anything out"],
        answer: 2,
        why: "The first two are only text, which other text can defeat. A tool that does not exist can't be called.",
        lesson: "/ai/prompt-injection",
      },
      {
        ask: "Your LangChain agent never uses the tool you gave it. What do you look at first?",
        options: ["The sentence that describes the tool", "The speed of the tool", "The number of threads"],
        answer: 0,
        why: "The LLM chooses by the name, the types and this sentence. It never sees the code.",
        lesson: "/ai/langchain",
      },
      {
        ask: "A payment must always be approved by a person. Where do you put this rule?",
        options: ["In the prompt, in capital letters", "In the description of the tool", "In the graph, as a step before paying"],
        answer: 2,
        why: "An LLM may ignore a sentence. It can't take a way that does not exist.",
        lesson: "/ai/langgraph",
      },
      {
        ask: "A base model is asked “What is the capital of France?” and writes three more questions. Why?",
        options: ["It does not know the answer", "It only learned to continue a text", "Its temperature is too low"],
        answer: 1,
        why: "On a quiz page, more questions would follow. Answering is what it learns in the second stage of the training.",
        lesson: "/ai/training-an-llm",
      },
      {
        ask: "Your vector search now and then misses the best text. Which number do you raise first?",
        options: ["How many candidates it keeps", "The length of the texts", "The temperature"],
        answer: 0,
        why: "More candidates find more, and take a little longer. You can change it at any time, without building the net again.",
        lesson: "/ai/vector-search",
      },
      {
        ask: "What does LoRA train?",
        options: ["All weights, but fewer times", "Two thin tables beside the frozen weights", "Only the prompt"],
        answer: 1,
        why: "Column times row gives a change for every weight, though only a few numbers were trained.",
        lesson: "/ai/fine-tuning",
      },
      {
        ask: "You ask an LLM for the invoice number in a mail that has none. How do you avoid a made-up one?",
        options: ["Write “be careful”", "Ask twice", "Say what it should write if there is none"],
        answer: 2,
        why: "Without a way out, a guess is the only answer it can give.",
        lesson: "/ai/writing-prompts",
      },
      {
        ask: "The LLM must fill in a form, and every reply fits. What can still be wrong?",
        options: ["A bracket may be missing", "The values", "Nothing"],
        answer: 1,
        why: "What does not fit the form is crossed out before it can be written. Whether 20 bikes were ordered, or 2, the form can't know.",
        lesson: "/ai/structured-output",
      },
      {
        ask: "Which task gains the most from several agents?",
        options: ["Reading up on ten companies", "Changing one file", "Answering a short question"],
        answer: 0,
        why: "The ten parts don't depend on each other. Each helper reads one, and sends back a short report.",
        lesson: "/ai/several-agents",
      },
      {
        ask: "A customer has moved from Bern to Oslo. What does the memory of your assistant do?",
        options: ["Add a second city", "Replace the note about the city", "Train the model again"],
        answer: 1,
        why: "With two cities in its notes, the LLM would pick one of them, and not always the right one.",
        lesson: "/ai/agent-memory",
      },
      {
        ask: "Your new prompt gets 9 of 10 test questions right, the old one 8 of 10. What do you know?",
        options: ["The new one is better", "The new one is 10% better", "Not much yet"],
        answer: 2,
        why: "One more of ten may be luck. Ask more questions, and look at which answers changed.",
        lesson: "/ai/testing-ai-answers",
      },
    ],
    challenges: [
      {
        title: "What does the chatbot cost?",
        task: "Your handbook has 200 pages, with about 600 tokens each. 1,000 customers ask one question a day. Say 1 million tokens cost $1. What do you pay a day if you send the whole handbook each time? And with RAG, if you send four parts of 300 tokens?",
        solution: [
          "The handbook has 200 × 600 = 120,000 tokens. A thousand questions make 120 million tokens, so $120 a day.",
          "Four parts have 1,200 tokens. A thousand questions make 1.2 million tokens, so $1.20 a day. That is a hundredth.",
          "The questions, the answers and the embeddings cost something too, but little next to this. Look up the real prices: answers usually cost more for each token than questions, and providers often charge less for a beginning that stays the same.",
        ],
        lesson: "/ai/retrieval-augmented-generation",
      },
      {
        title: "Find the holes in this agent",
        task: "A colleague shows you an agent that answers mails to the company. What can go wrong? There are at least four holes.",
        given: `messages = [{"role": "user", "content": mail.text}]
while True:
    reply = llm(messages, tools)
    if "tool" not in reply:
        break
    result = eval(f"{reply['tool']}(**{reply['args']})")
    messages.append({"role": "tool", "content": str(result)})
send_mail(mail.sender, reply["text"])`,
        solution: [
          "There is no limit. If the LLM keeps asking for tools, the loop runs, and costs money, for ever.",
          "It uses eval, so whatever the LLM writes is run as a program. Look the tool up by its name in a fixed list instead.",
          "The mail comes from a stranger, and its text can give orders to the LLM. So the agent must have only tools that are harmless even if a stranger chooses what they do.",
          "The answer goes out without anybody reading it. Let a person approve it, at least at first.",
          "Also: the reply of the LLM is never added to the messages, so it does not know what it has asked for. And if a tool fails, the whole program ends.",
        ],
        lesson: "/ai/ai-agents",
      },
      {
        title: "It gives wrong answers",
        task: "Your RAG chatbot says that returns are possible within 14 days. The handbook says 30. In which order do you look for the mistake?",
        solution: [
          "First look at the parts that were found for this question. If the rule about 30 days is not among them, the search is the problem, and no better model will help.",
          "Perhaps an old handbook with 14 days is still in the store. Or the rule was cut in two. Or customers say “send back”, and only the search by words was used.",
          "If the right part was there, look at the prompt. Does it say to answer only from the texts? Were there so many parts that the right one got lost? Did two of them say different things?",
          "Then write the question and the right answer into a list, and run this list after every change. Otherwise you repair one answer and break three others.",
        ],
        lesson: "/ai/retrieval-augmented-generation",
      },
    ],
  },
  {
    subject: "aws",
    seoTitle: "AWS Practice: Questions and Challenges",
    description:
      "Test yourself on AWS Regions and zones, IAM policies, VPC networks, S3, ECS and Lambda. Quick questions with reasons, and three tasks.",
    intro: "Fourteen quick questions, then three tasks: find out why a server cannot be reached, repair a dangerous policy, and choose the parts for a small shop.",
    questions: [
      {
        ask: "You need 4 servers at the busiest hour, and run in two zones. How many do you start to survive the loss of a zone?",
        options: ["4", "6", "8"],
        answer: 2,
        why: "The zone that is left must carry everything alone, so it needs 4. That makes 8 in all. With three zones, 6 would do.",
        lesson: "/aws/regions-and-zones",
      },
      {
        ask: "Your customers are in India, and the law says that their data must stay there. What do you choose first?",
        options: ["The Region", "The zone", "The size of the server"],
        answer: 0,
        why: "The Region decides in which country the data lies. Zones are only parts of it.",
        lesson: "/aws/regions-and-zones",
      },
      {
        ask: "A user has no policy at all. What may this user do?",
        options: ["Read everything", "Nothing", "Whatever nobody has forbidden"],
        answer: 1,
        why: "IAM says no unless something says yes. A missing rule is a no.",
        lesson: "/aws/iam",
      },
      {
        ask: "A program on an EC2 server must read a bucket. How does it get its rights?",
        options: ["With your own key in the code", "With the root user's password", "With a role for the server"],
        answer: 2,
        why: "With a role, AWS hands the server keys that run out by themselves. There is nothing in the code that could be stolen.",
        lesson: "/aws/iam",
      },
      {
        ask: "What makes a subnet private?",
        options: ["It has no route to an internet gateway", "It holds a database", "Its name is “private”"],
        answer: 0,
        why: "Only the route table counts. What stands in the subnet, and what it is called, change nothing.",
        lesson: "/aws/vpc",
      },
      {
        ask: "A server in a private subnet must download updates. What does it need?",
        options: ["A public address", "A NAT gateway", "An open port 443 for everybody"],
        answer: 1,
        why: "The NAT gateway asks in its place and brings back the answer. Nobody outside can start a connection to the server.",
        lesson: "/aws/vpc",
      },
      {
        ask: "In a bucket with versioning, somebody deletes a file. How do you get it back?",
        options: ["Remove the delete marker", "Ask AWS for a backup", "It is gone"],
        answer: 0,
        why: "The delete only put a marker on top. Without it, the newest version is there again.",
        lesson: "/aws/s3",
      },
      {
        ask: "Bills must be kept for seven years, and nobody reads them. Which class of S3 fits?",
        options: ["Standard", "Express One Zone", "Glacier Deep Archive"],
        answer: 2,
        why: "It is the cheapest for storing. Fetching something takes hours, which does no harm here.",
        lesson: "/aws/s3",
      },
      {
        ask: "Three servers are 80% busy, and the goal is 60%. How many does the group want?",
        options: ["3", "4", "5"],
        answer: 1,
        why: "3 × 80 ÷ 60 is exactly 4.",
        lesson: "/aws/auto-scaling",
      },
      {
        ask: "Your servers need five minutes to get ready, and every Friday at six the crowd comes within one minute. What helps?",
        options: ["A goal of 95%", "Starting servers by the clock, before six", "A smaller highest number"],
        answer: 1,
        why: "Auto Scaling reacts when it is already full. If you know when the crowd comes, be ready before.",
        lesson: "/aws/auto-scaling",
      },
      {
        ask: "A report is written once each night and then finished. How do you run it on ECS?",
        options: ["As a service with one task", "As a single task", "As a cluster of its own"],
        answer: 1,
        why: "A service would start it again as soon as it ends, all night long. A single task may simply finish.",
        lesson: "/aws/ecs",
      },
      {
        ask: "A service runs four tasks. During a new version, at least 50% must be healthy. How many may ECS stop at once?",
        options: ["1", "2", "4"],
        answer: 1,
        why: "Half of four must stay, so two may go. ECS starts new ones in their place before it stops the rest.",
        lesson: "/aws/ecs",
      },
      {
        ask: "A function takes 200 ms and gets 50 requests a second. About how many environments are busy at once?",
        options: ["10", "50", "250"],
        answer: 0,
        why: "50 × 0.2 seconds is 10.",
        lesson: "/aws/lambda",
      },
      {
        ask: "Where do you open the connection to the database in a Lambda function?",
        options: ["At the start of the handler", "In a file in /tmp", "Outside the handler"],
        answer: 2,
        why: "What is outside runs once for each environment. All warm calls then use the same connection.",
        lesson: "/aws/lambda",
      },
    ],
    challenges: [
      {
        title: "Nobody can reach the server",
        task: "You start a web server in a new subnet of your VPC. The program runs, but the browser waits for ever. In which order do you look?",
        solution: [
          "The address: does the server have a public address? Without one, the internet gateway cannot pass anything on.",
          "The route: does the route table of this subnet have a line 0.0.0.0/0 that leads to the internet gateway? And is this table really the one of this subnet?",
          "The guard: does the security group allow port 443, or 80, from everybody?",
          "The network ACL of the subnet, if somebody has changed it. It must also let the answers out.",
          "The program: does it listen on all addresses, or only on 127.0.0.1? Waiting for ever usually means that a packet was dropped on the way. “Connection refused” means that the server was reached, but nothing listens on that port.",
        ],
        lesson: "/aws/vpc",
      },
      {
        title: "Repair this policy",
        task: "This policy belongs to a program that makes photos small. It reads from the bucket shop-files, folder photos, and writes into the bucket shop-small. What is wrong, and what would you write?",
        given: `{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "*", "Resource": "*" }
  ]
}`,
        solution: [
          "The program may do everything in the whole account: read all bills, delete every bucket, make new users. If somebody finds a hole in it, all of that is theirs.",
          "It needs two things: read photos, and write small ones. So it gets two statements, each with one action and one place.",
          "It needs no Deny. What is not allowed is forbidden anyway.",
        ],
        code: `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::shop-files/photos/*"
    },
    {
      "Effect": "Allow",
      "Action": "s3:PutObject",
      "Resource": "arn:aws:s3:::shop-small/*"
    }
  ]
}`,
        lesson: "/aws/iam",
      },
      {
        title: "A small shop on AWS",
        task: "A shop has a website with a steady flow of customers, a database, product photos, and one job each night that writes a report in two minutes. Which parts do you choose, and where do they stand?",
        solution: [
          "The website: an Auto Scaling group with at least two servers in two zones, and a load balancer in front. Only the balancer stands in the public subnets.",
          "The database: in private subnets, with a standby in a second zone. Its security group lets in only the web servers.",
          "The photos: in S3, with versioning. The bucket stays private, and visitors get the photos through CloudFront.",
          "The report: a Lambda function that the clock starts. Two minutes are far below the limit, and it costs nothing for the rest of the day.",
          "Each part gets a role of its own, with only what it needs. For a shop with ten visitors a day, this is too much: one small server and good backups are an honest answer, too.",
        ],
        lesson: "/aws/regions-and-zones",
      },
    ],
  },
];
