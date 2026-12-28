import type { BuildSteps, Layer, Lesson, Packet } from "@/lib/lesson";
import { counters, readNumber } from "../kit";
import { PHONE, phoneToServer, SERVER, story } from "../network";
import { data, LARGEST_PIECE, tcpPacket, type Flag } from "../packets";

const [PHONE_START, SERVER_START] = [1000, 5000];
const PIECE = 4;
const [ONE_WAY, WAIT] = [28, 200];

export type Event =
  | { kind: "piece"; n: number; seq: number; text: string; lost: boolean; again: boolean; at: number }
  | { kind: "ack"; next: number; waiting: number[]; at: number };

/** Sends the pieces of a text, of which one may be lost the first time. Records what each side sends. */
export function send(pieces: string[], lost: number | null, start = PHONE_START + 1): Event[] {
  const events: Event[] = [];
  const seqOf = (n: number) => start + pieces.slice(0, n).join("").length;
  const arrived = new Set<number>();
  let at = 84;
  const deliver = (n: number, isLost: boolean, again: boolean) => {
    events.push({ kind: "piece", n, seq: seqOf(n), text: pieces[n], lost: isLost, again, at });
    if (isLost) return;
    arrived.add(n);
    // The receiver confirms only what it has without a gap.
    let whole = 0;
    while (arrived.has(whole)) whole++;
    events.push({ kind: "ack", next: seqOf(whole), waiting: [...arrived].filter((i) => i > whole), at: at + ONE_WAY });
  };
  pieces.forEach((_, n) => {
    deliver(n, n === lost, false);
    at += ONE_WAY * 2;
  });
  if (lost !== null) {
    at += WAIT;
    deliver(lost, false, true);
  }
  return events;
}

function run(text: string, lost: number | null, isOwn = false) {
  const pieces = text.match(new RegExp(`.{1,${PIECE}}`, "g"))!;
  const events = send(pieces, lost);
  const { step, steps, exchange } = story(phoneToServer);
  let id = 40;
  const packet = (from: "phone" | "server", at: number, short: string, info: string, seq: number, ack: number, flags: Flag[], payload: Layer[] = [], isLost = false): Packet => {
    const isPhone = from === "phone";
    const route = isPhone ? { from: PHONE, to: SERVER, fromPort: 50112, toPort: 9000 } : { from: SERVER, to: PHONE, fromPort: 9000, toPort: 50112, ttl: 55 };
    const options = flags.includes("SYN") ? LARGEST_PIECE : undefined;
    return {
      from,
      to: isPhone ? "server" : "phone",
      at,
      short,
      info,
      ...(isLost && { lost: true }),
      layers: tcpPacket({ ...route, id: id++ }, { seq, ack, flags, options }, payload),
    };
  };
  const mine = PHONE_START + 1;
  const theirs = SERVER_START + 1;
  const end = mine + text.length;
  const state = (sent: number, confirmed: number) => counters({ "Bytes sent": sent, "Bytes confirmed": confirmed });

  step({
    title: isOwn ? `Send “${text}”` : "The network loses things",
    text: isOwn
      ? `Your text is cut into ${pieces.length} pieces of up to ${PIECE} letters. ${lost === null ? "Nothing gets lost this time." : `Piece ${lost + 1} gets lost the first time.`}`
      : `You send “${text}” to a server. On the way, packets can get lost, arrive twice, or arrive in the wrong order. How can the server still get exactly your text?`,
    active: "phone",
  });
  step(
    {
      title: "Say hello, and give a number",
      text: `Your phone asks to connect. This packet is called SYN. It says from which number your phone will count its bytes: ${PHONE_START}.`,
      field: "Sequence number",
      lines: [0],
    },
    packet("phone", 0, "SYN", `SYN, I count from ${PHONE_START}`, PHONE_START, 0, ["SYN"]),
  );
  step(
    {
      title: "The server says hello back",
      text: `It confirms your number and gives its own, ${SERVER_START}. “Next I expect ${mine}” means that it has everything before that.`,
      callout: { kind: "idea", text: "Real connections start at a random number, so that strangers cannot guess it." },
      field: "Acknowledgement number",
      lines: [0],
    },
    packet("server", ONE_WAY, "SYN", `SYN + ACK, I count from ${SERVER_START}`, SERVER_START, mine, ["SYN", "ACK"]),
  );
  step(
    {
      title: "Connected",
      text: "Your phone confirms the server's number. Three packets, and both sides know that the other one is there and can hear them. This is the three-way handshake.",
      callout: { kind: "cost", text: "One round trip before any data. It is the price for being sure." },
      field: "Header length and flags",
      lines: [0],
    },
    packet("phone", ONE_WAY * 2, "ACK", "ACK, we are connected", mine, theirs, ["ACK"]),
  );

  let confirmed = 0;
  let sent = 0;
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (event.kind !== "piece") continue;
    const next = events[i + 1];
    const reply = next?.kind === "ack" ? next : undefined;
    sent = Math.max(sent, event.seq - mine + event.text.length);
    if (reply) confirmed = reply.next - mine;
    const from = `“${event.text}”, bytes from ${event.seq}`;
    const going = packet("phone", event.at, event.text.trim(), event.again ? `Again: ${from}` : from, event.seq, theirs, ["PSH", "ACK"], [data(event.text)], event.lost);
    const words = event.lost
      ? {
          title: `Piece ${event.n + 1} gets lost`,
          text: `“${event.text}” never arrives. Perhaps a router on the way was too busy. Nobody tells your phone, and the server does not know that it missed something.`,
          lines: [1, 2],
          field: "Sequence number",
        }
      : event.again
        ? {
            title: "Send it again",
            text: `No confirmation for ${event.seq} came in time, so your phone sends the same bytes again. The server puts them in the gap, and confirms everything up to ${reply!.next} at once.`,
            callout: { kind: "cost" as const, text: `The wait was ${WAIT} ms. Losing packets makes a connection slow, not wrong.` },
            lines: [5],
            field: "Acknowledgement number",
          }
        : reply!.waiting.length > 0
          ? {
              title: `Piece ${event.n + 1} arrives, but there is a gap`,
              ...(reply!.waiting.length === 1
                ? {
                    text: `The server keeps “${event.text}”, but still answers “next I expect ${reply!.next}”. It never confirms anything behind a gap.`,
                    callout: { kind: "idea" as const, text: "The numbers show where each piece belongs, so the order of arrival does not matter." },
                  }
                : { text: `The server keeps “${event.text}” too, and repeats: “next I expect ${reply!.next}”. The same answer again and again is a sign that something is missing.` }),
              lines: [3, 4],
              field: "Acknowledgement number",
            }
          : {
              title: `Piece ${event.n + 1} of ${pieces.length}`,
              text:
                event.n === 0
                  ? `Your phone sends “${event.text}”, starting at byte ${event.seq}. The server confirms: “I have everything before ${reply!.next}”. That is ${event.text.length} bytes further.`
                  : `“${event.text}” starts at byte ${event.seq}. The server has everything before ${reply!.next} now.`,
              lines: [1, 3],
              field: "Acknowledgement number",
            };
    step(
      { ...words, counters: state(sent, confirmed) },
      going,
      ...(reply ? [packet("server", reply.at, "ACK", `ACK, next I expect ${reply.next}`, theirs, reply.next, ["ACK"])] : []),
    );
  }

  const done = events.at(-1)!.at + ONE_WAY;
  step(
    {
      title: "Say goodbye",
      text: "Everything is confirmed, so your phone closes with FIN: “I have nothing more to send”. The server confirms it and closes its side as well.",
      field: "Header length and flags",
      lines: [6],
      counters: state(text.length, text.length),
    },
    packet("phone", done, "FIN", "FIN, I am finished", end, theirs, ["FIN", "ACK"]),
    packet("server", done + ONE_WAY, "FIN", "FIN + ACK, so am I", theirs, end + 1, ["FIN", "ACK"]),
    packet("phone", done + ONE_WAY * 2, "ACK", "ACK, goodbye", end + 1, theirs + 1, ["ACK"]),
  );
  if (!isOwn) {
    step({
      title: "The whole idea",
      text: "Number every byte. Confirm what has arrived without a gap. Send again what was not confirmed. That turns a network that loses things into one that seems never to lose any.",
      quiet: true,
      counters: state(text.length, text.length),
    });
  }
  return { steps, exchange };
}

export const build: BuildSteps = ({ text, lost }) => {
  const message = text.trim();
  if (!/^[ -~]{2,16}$/.test(message)) return { error: "Enter a text of 2 to 16 letters, without accents or emoji." };
  const pieces = Math.ceil(message.length / PIECE);
  const which = readNumber(lost, "The lost piece", 0, pieces);
  if (typeof which === "string") return { error: which };
  return run(message, which === 0 ? null : which - 1, true);
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "tcp",
  title: "TCP",
  seoTitle: "How TCP Works: Handshake, ACKs and Lost Packets",
  description:
    "See the TCP handshake, sequence numbers, acknowledgements and a lost packet sent again, one packet at a time and byte by byte. Try your own text.",
  intro:
    "TCP makes an unreliable network reliable. It numbers every byte, the receiver confirms what it has without a gap, and the sender repeats whatever is not confirmed. The price is some waiting, before the first byte and after each loss.",
  code: [
    "connect: SYN, SYN + ACK, ACK",
    "send a piece, numbered by its first byte",
    "start a timer for it",
    "receiver: confirm all before the first gap",
    "receiver: keep pieces that came early",
    "timer ran out: send that piece again",
    "close: FIN from both sides",
  ],
  ...run("3 cups of tea", 1),
  input: [
    { name: "text", label: "Your text", value: "Hello out there" },
    { name: "lost", label: "Lost piece, 0 for none", value: "3" },
  ],
  questions: [
    {
      after: "Piece 2 gets lost",
      ask: "Now piece 3 arrives. What does the server answer?",
      options: ["“I have everything”", "“I still expect piece 2”", "Nothing"],
      answer: 1,
      why: "It confirms only what has no gap before it. Many real connections add which later pieces have arrived.",
    },
    {
      after: "Piece 4 arrives, but there is a gap",
      ask: "The server still expects byte 1005. What does your phone do?",
      options: ["Send that piece again", "Start again from the beginning", "Close the connection"],
      answer: 0,
      why: "Only the missing piece is needed. The server kept the others.",
    },
  ],
  notes: [
    {
      title: "What real TCP does better",
      list: [
        "Pieces are much larger, usually up to 1,460 bytes. Here they have 4, so that you can read them.",
        "It sends many pieces before the first confirmation arrives. The window says how many bytes the receiver has room for.",
        "It does not always wait for the timer. Three repeated confirmations for the same number are a sign that a piece was lost, and it is sent again at once.",
        "It starts slowly and speeds up while nothing is lost. When something is, it slows down. This keeps the network from filling up.",
      ],
    },
    {
      title: "SYN and FIN count as one byte",
      paragraphs: [
        "The first data byte is 1001 and not 1000, because the SYN used up a number. The same is true for FIN. This way they can be confirmed, and sent again, like data.",
      ],
    },
    {
      title: "What TCP does not do",
      list: [
        "It does not hide anything. Encryption is the job of TLS, which runs on top of it.",
        "It does not keep your messages apart. The receiver gets a stream of bytes, and the program has to know where a message ends.",
        "It cannot promise delivery. If the cable is cut, it gives up after a while and tells the program.",
      ],
    },
    {
      title: "TCP or UDP?",
      paragraphs: [
        "Use TCP when every byte matters: web pages, files, email, databases. Use UDP when being late is worse than being lost, as in calls and fast games.",
      ],
    },
  ],
  keywords: ["transmission control protocol", "three-way handshake", "syn ack", "sequence number", "acknowledgement", "retransmission", "packet loss", "fin"],
  related: [
    { path: "/networking/udp", why: "The opposite choice: no handshake, no confirmation and no waiting." },
    { path: "/networking/http", why: "What browsers and servers say to each other over such a connection." },
  ],
};
