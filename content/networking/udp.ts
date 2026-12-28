import type { BuildSteps, Lesson, Packet } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { phone, PHONE, router, story, type Network } from "../network";
import { data, udpPacket } from "../packets";

const FRIEND = "203.0.113.40";
const network: Network = {
  hosts: [phone, router, { id: "friend", name: "friend's phone", piece: "phone", place: [6, 5] }],
  lines: [["phone", "router"], ["router", "friend"]],
};
const EVERY = 200;

/** What the friend can play: the words that arrived, with a gap for the others. */
export const heard = (words: string[], lost: number | null) => words.map((word, i) => (i === lost ? "…" : word)).join(" ");

function run(words: string[], lost: number | null, isOwn = false) {
  const { step, steps, exchange } = story(network);
  const packet = (i: number): Packet => ({
    from: "phone",
    to: "friend",
    at: i * EVERY,
    short: String(i + 1),
    info: `${i + 1}: “${words[i]}”`,
    ...(i === lost && { lost: true }),
    layers: udpPacket({ from: PHONE, to: FRIEND, fromPort: 40000, toPort: 40000, id: 80 + i }, [data(`${i + 1} ${words[i]}`)]),
  });
  const count = (sent: number) => counters({ Sent: sent, Arrived: sent - (lost !== null && lost < sent ? 1 : 0), Answers: 0 });
  const soFar = (n: number) => heard(words.slice(0, n), lost);

  step({
    title: isOwn ? "Your words, one packet each" : "A call cannot wait",
    text: isOwn
      ? `You say “${words.join(" ")}”. ${lost === null ? "Every packet arrives this time." : `Packet ${lost + 1} gets lost.`}`
      : "You are on a call. If one bit of sound gets lost, should the call stop until it is sent again? Then you would hear silence, and be late for ever after. For sound, late is worse than lost.",
    active: "phone",
  });
  words.forEach((word, i) => {
    const isLost = i === lost;
    const explained =
      i === 0
        ? {
            title: "Just send it",
            text: `Your phone puts “${word}” in a packet and sends it. No hello first, and no question whether anyone is listening. This is UDP.`,
            field: "To port",
            lines: [0, 1],
          }
        : isLost
          ? {
              title: `Packet ${i + 1} gets lost`,
              text: `“${word}” never arrives. UDP does not notice, and your phone is not told. It simply goes on.`,
              callout: { kind: "watch-out" as const, text: "If every packet matters, either use TCP or let your program check." },
              field: "Text",
              lines: [0, 1],
            }
          : i - 1 === lost
            ? {
                title: `Packet ${i + 1} is played at once`,
                text: `After ${i - 1 === 0 ? "nothing" : i - 1} comes ${i + 1}, so your friend's app knows that something is missing. It plays a tiny gap and goes on: “${soFar(i + 1)}”.`,
                callout: { kind: "idea" as const, text: `The number ${i + 1} in the data was put there by the app. UDP has no numbers of its own.` },
                field: "Text",
                lines: [2, 3],
              }
            : { title: `Packet ${i + 1} arrives`, text: `Your friend hears “${soFar(i + 1)}” so far.`, field: "Text", lines: [0, 1, 2] };
    step({ ...explained, counters: count(i + 1) }, packet(i));
    if (i === 0 && !isOwn) {
      step({
        title: "Only eight bytes on top",
        text: "The whole UDP header has four fields: from which port, to which port, how long, and a checksum. TCP needs at least 20 bytes, because it also numbers and confirms.",
        callout: { kind: "idea", text: "A port says which program the packet is for." },
        field: "Length",
        lines: [1],
        counters: count(1),
      });
    }
  });
  if (!isOwn) {
    step({
      title: "Damaged packets disappear",
      text: "The checksum is a sum over the data. The receiver adds it up again. If the result is different, a bit changed on the way, and the packet is thrown away. To the app it looks lost.",
      field: "Checksum",
      lines: [2],
      counters: count(words.length),
    });
    step({
      title: "No brakes",
      text: "TCP slows down when the network is full. UDP does not, so a program that sends too much makes it worse for everyone. Good apps watch how much gets lost, and send less.",
      callout: { kind: "cost", text: "UDP gives you freedom. Order, repeats and brakes become your job." },
      lines: [4],
      quiet: true,
      counters: count(words.length),
    });
  }
  step({
    title: isOwn ? "What your friend heard" : "The whole idea",
    text: isOwn
      ? `“${heard(words, lost)}”. ${words.length} packets, no answers and no waiting.`
      : "Put the data in a packet, add two ports, a length and a checksum, and send. Nothing is confirmed or repeated. That makes UDP simple and quick, and leaves the rest to the program.",
    quiet: true,
    active: "friend",
    counters: count(words.length),
  });
  return { steps, exchange };
}

export const build: BuildSteps = ({ words, lost }) => {
  const list = words.trim().split(/\s+/);
  if (list.length < 2 || list.length > 6 || list.some((word) => !/^[!-~]{1,10}$/.test(word))) {
    return { error: "Enter 2 to 6 words of up to 10 letters, without accents or emoji." };
  }
  const which = readNumber(lost, "The lost packet", 0, list.length);
  if (typeof which === "string") return { error: which };
  return run(list, which === 0 ? null : which - 1, true);
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "udp",
  title: "UDP",
  seoTitle: "How UDP Works, and When It Beats TCP",
  description:
    "Watch a call travel as UDP packets: no handshake, no confirmation, and a lost packet that nobody repeats. Open the 8-byte header and try your own words.",
  intro:
    "UDP sends a packet and forgets it. There is no handshake, no confirmation and no second try. That is right for calls, games and short questions, where waiting for a lost packet would be worse than losing it.",
  code: [
    "put the data in a packet",
    "add ports, length, checksum; send; forget",
    "receiver: wrong checksum? throw it away",
    "app: use what arrives, skip what is missing",
    "app: too much is lost? send less",
  ],
  ...run(["Can", "you", "hear", "me?"], 1),
  input: [
    { name: "words", label: "What you say", value: "See you at eight" },
    { name: "lost", label: "Lost packet, 0 for none", value: "4" },
  ],
  questions: [
    {
      after: "Only eight bytes on top",
      ask: "The next packet gets lost. Who tells your phone?",
      options: ["The router", "Your friend's phone", "Nobody"],
      answer: 2,
      why: "UDP does not number or confirm anything.",
    },
    {
      after: "Packet 4 arrives",
      ask: "A bit of a packet changes on the way. What does the receiver do with it?",
      options: ["Repair it", "Throw it away", "Ask for it again"],
      answer: 1,
      why: "The checksum shows that something is wrong, but not what.",
    },
  ],
  notes: [
    {
      title: "Who uses UDP",
      list: [
        "Voice and video calls: a gap of 20 milliseconds is hardly heard.",
        "Fast games: the newest position matters, not the one before.",
        "DNS: one small question and one small answer. If nothing comes back, ask again.",
        "DHCP: a phone without an address cannot open a connection.",
        "QUIC, the base of HTTP/3: it builds its own numbers and repeats on top of UDP.",
      ],
    },
    {
      title: "UDP and TCP side by side",
      list: [
        "Before the first data: UDP needs nothing, TCP one round trip.",
        "Header: 8 bytes for UDP, 20 or more for TCP.",
        "Lost data: UDP does nothing, TCP sends it again.",
        "Order: UDP gives packets as they arrive, TCP always in order.",
        "Limits: UDP keeps packets apart as you sent them, TCP gives one long stream.",
      ],
    },
    {
      title: "How this lesson was made",
      paragraphs: [
        "Each packet carries a whole word here, so that you can read it. A real call sends about 50 packets a second, each with 20 milliseconds of sound, usually encrypted. Two phones also need some help to find each other through their routers.",
      ],
    },
  ],
  keywords: ["user datagram protocol", "datagram", "tcp vs udp", "packet loss", "voip", "ports", "checksum", "real time"],
  related: [
    { path: "/networking/tcp", why: "What it takes to make sure that everything arrives." },
    { path: "/networking/dns", why: "The most common use of UDP: a question and an answer." },
  ],
};
