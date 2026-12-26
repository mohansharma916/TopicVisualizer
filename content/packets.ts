import type { Field, Layer } from "@/lib/lesson";

/*
 * Builds packets byte by byte. Bytes are written as hex, two characters each.
 * tests/packets.test.ts builds packets from real recordings again and compares every byte.
 */

const field = (name: string, hex: string, value: string, note?: string): Field => (note ? { name, hex, value, note } : { name, hex, value });

export const bytes = (n: number, size: number) => n.toString(16).padStart(size * 2, "0");
export const textToHex = (text: string) => Array.from(new TextEncoder().encode(text), (b) => bytes(b, 1)).join("");
export const hexOf = (layers: Layer[]) => layers.flatMap(({ fields }) => fields.map(({ hex }) => hex)).join("");
export const sizeOf = (hex: string) => hex.length / 2;
const address = (ip: string) => ip.split(".").map((part) => bytes(Number(part), 1)).join("");
const dotted = (hex: string) => hex.match(/../g)!.map((b) => parseInt(b, 16)).join(".");

/** The internet checksum: add up all pairs of bytes, carry round, and flip every bit. */
export function checksum(hex: string) {
  let sum = 0;
  for (let i = 0; i < hex.length; i += 4) sum += parseInt(hex.slice(i, i + 4).padEnd(4, "0"), 16);
  while (sum > 0xffff) sum = (sum & 0xffff) + (sum >>> 16);
  return ~sum & 0xffff;
}

/** Fills in the checksum of a header that was built with zeros in its place. */
function seal(layer: Layer, covered: string): Layer {
  // UDP writes a sum of 0 as ffff, because 0 there means "not used". TCP and IP never get here with 0 in practice.
  const sum = bytes(checksum(covered) || 0xffff, 2);
  return { ...layer, fields: layer.fields.map((f) => (f.name === "Checksum" ? { ...f, hex: sum, value: `0x${sum}` } : f)) };
}

export type Route = { from: string; to: string; fromPort: number; toPort: number; id?: number; ttl?: number; df?: boolean; tos?: number };

function ipv4({ from, to, id = 0, ttl = 64, df = true, tos = 0 }: Route, protocol: 6 | 17, length: number): Layer {
  const layer: Layer = {
    name: "IPv4",
    fields: [
      field("Version and header length", "45", "4, and 20 bytes", "The 4 is the version. The 5 counts groups of 4 bytes."),
      field("Type of service", bytes(tos, 1), tos ? "Special" : "Normal", "Lets a network carry some packets first."),
      field("Total length", bytes(20 + length, 2), `${20 + length} bytes`, "This header and everything after it."),
      field("Identification", bytes(id, 2), String(id), "Helps to put a packet together again if it was cut up on the way."),
      field("Flags and offset", df ? "4000" : "0000", df ? "Do not cut up" : "May be cut up", "Whether the packet may be cut into smaller ones, and which piece this is."),
      field("Time to live", bytes(ttl, 1), String(ttl), "Each router takes off 1. At 0 the packet is thrown away, so it cannot go round for ever."),
      field("Protocol", bytes(protocol, 1), protocol === 6 ? "6, TCP" : "17, UDP", "What comes after this header."),
      field("Checksum", "0000", "", "A sum over this header. If it does not match, the header was damaged on the way."),
      field("From address", address(from), from, "Four numbers, one byte each."),
      field("To address", address(to), to, "Four numbers, one byte each. Routers read this to choose the way."),
    ],
  };
  return seal(layer, hexOf([layer]));
}

const ports: Record<number, string> = { 53: "DNS", 67: "DHCP server", 68: "DHCP client", 80: "HTTP", 443: "HTTPS" };
const port = (name: string, n: number) =>
  field(name, bytes(n, 2), ports[n] ? `${n}, ${ports[n]}` : String(n), "The address finds the machine. The port finds the program on it.");

/** What both checksums also cover: the addresses, the protocol and the length. */
const pseudoHeader = ({ from, to }: Route, protocol: number, length: number) => address(from) + address(to) + bytes(protocol, 2) + bytes(length, 2);

export function udpPacket(route: Route, payload: Layer[]): Layer[] {
  const length = 8 + sizeOf(hexOf(payload));
  const udp: Layer = {
    name: "UDP",
    fields: [
      port("From port", route.fromPort),
      port("To port", route.toPort),
      field("Length", bytes(length, 2), `${length} bytes`, "This header and the data after it."),
      field("Checksum", "0000", "", "A sum over the data and the addresses. A damaged packet is thrown away."),
    ],
  };
  return [ipv4(route, 17, length), seal(udp, pseudoHeader(route, 17, length) + hexOf([udp, ...payload])), ...payload];
}

const flagNames = ["FIN", "SYN", "RST", "PSH", "ACK"] as const;
export type Flag = (typeof flagNames)[number];
type Tcp = { seq: number; ack?: number; flags: Flag[]; window?: number; /** Hex. */ options?: string };

/** The option that says how much data fits in one packet: 1,460 bytes. */
export const LARGEST_PIECE = "020405b4";

export function tcpPacket(route: Route, { seq, ack = 0, flags, window = 64240, options = "" }: Tcp, payload: Layer[] = []): Layer[] {
  const header = 20 + sizeOf(options);
  const length = header + sizeOf(hexOf(payload));
  const bits = flags.reduce((sum, flag) => sum + 2 ** flagNames.indexOf(flag), 0);
  const tcp: Layer = {
    name: "TCP",
    fields: [
      port("From port", route.fromPort),
      port("To port", route.toPort),
      field("Sequence number", bytes(seq, 4), String(seq), "The number of the first byte in this packet. SYN and FIN count as one byte each."),
      field("Acknowledgement number", bytes(ack, 4), ack ? String(ack) : "Not used", "“I have everything before this number. Send this one next.”"),
      field(
        "Header length and flags",
        bytes((header / 4) * 4096 + bits, 2),
        `${header} bytes, ${flags.join(" + ")}`,
        "SYN opens, ACK confirms, PSH means “hand this over now”, and FIN closes.",
      ),
      field("Window", bytes(window, 2), `${window} bytes`, "How much more the sender of this packet has room to receive."),
      field("Checksum", "0000", "", "A sum over the data and the addresses. A damaged packet is thrown away, and then sent again."),
      field("Urgent pointer", "0000", "Not used"),
      ...(options ? [field("Options", options, options === LARGEST_PIECE ? "Largest piece: 1460 bytes" : `${sizeOf(options)} bytes`, "Extra settings, agreed when the connection opens.")] : []),
    ],
  };
  return [ipv4(route, 6, length), seal(tcp, pseudoHeader(route, 6, length) + hexOf([tcp, ...payload])), ...payload];
}

export const data = (text: string, name = "Data"): Layer => ({ name, fields: [field("Text", textToHex(text), text)] });

/* DNS */

const recordTypes = { A: 1, NS: 2, MX: 15, TXT: 16 };
export type DnsRecord = { name: string; type: "A" | "NS"; ttl: number; data: string };
type Dns = {
  id: number;
  name: string;
  type?: keyof typeof recordTypes;
  response?: boolean;
  /** Asks the other side to do all the work. */
  recursion?: boolean;
  /** The other side can do all the work. */
  canRecurse?: boolean;
  /** This answer comes from the server that is in charge of the name. */
  authoritative?: boolean;
  answers?: DnsRecord[];
  authorities?: DnsRecord[];
  additional?: DnsRecord[];
};

export function dns({ id, name, type = "A", response, recursion, canRecurse, authoritative, answers = [], authorities = [], additional = [] }: Dns): Layer {
  const known = new Map<string, number>(); // where each name was first written, to point back at it
  let at = 12;
  const writeName = (full: string, start: number) => {
    let hex = "";
    for (let rest = full; rest; rest = rest.split(".").slice(1).join(".")) {
      const seen = known.get(rest);
      if (seen !== undefined) return hex + bytes(0xc000 + seen, 2);
      known.set(rest, start + sizeOf(hex));
      const label = rest.split(".")[0];
      hex += bytes(label.length, 1) + textToHex(label);
    }
    return `${hex}00`;
  };
  const add = (...fields: Field[]) => {
    at += fields.reduce((sum, { hex }) => sum + sizeOf(hex), 0);
    return fields;
  };
  const record = ({ name, type, ttl, data }: DnsRecord): Field[] => {
    const owner = writeName(name, at);
    const start = at + sizeOf(owner) + 10;
    const value = type === "A" ? address(data) : writeName(data, start);
    return add(
      field("About", owner, name, owner.startsWith("c0") ? "Not the name itself: c0 means “the name is written earlier, at this byte”." : undefined),
      field("Record type and class", bytes(recordTypes[type], 2) + "0001", type === "A" ? "A, internet" : "NS, internet", type === "A" ? "An IPv4 address." : "The name of a server that knows more."),
      field("Keep for", bytes(ttl, 4), `${ttl} seconds`, "After this time the answer must be asked for again. It is called the TTL."),
      field("Size of answer", bytes(sizeOf(value), 2), `${sizeOf(value)} bytes`),
      field(type === "A" ? "Address" : "Ask this server", value, data),
    );
  };
  const flags = (response ? 0x8000 : 0) + (authoritative ? 0x400 : 0) + (recursion ? 0x100 : 0) + (canRecurse ? 0x80 : 0);
  const meaning = response ? (authoritative ? "Answer, from the server in charge" : "Answer") : recursion ? "Question, find the full answer" : "Question, tell me what you know";
  const count = (name: string, list: unknown[]) => field(name, bytes(list.length, 2), String(list.length));
  return {
    name: "DNS",
    fields: [
      field("Question number", bytes(id, 2), String(id), "A random number. The answer carries the same one, so it can be matched to its question."),
      field("Kind", bytes(flags, 2), meaning, "Each bit is a yes or a no: is it an answer, is it final, did anything go wrong."),
      field("Questions", "0001", "1"),
      count("Answers", answers),
      count("Servers to ask", authorities),
      count("Extra records", additional),
      ...add(
        field("Name", writeName(name, at), name, "Each part has its length in front. A zero ends the name. No dots are sent."),
        field("Type", bytes(recordTypes[type], 2), type === "A" ? "A, an IPv4 address" : type, "What is wanted for this name."),
        field("Class", "0001", "Internet"),
      ),
      ...answers.flatMap(record),
      ...authorities.flatMap(record),
      ...additional.flatMap(record),
    ],
  };
}

/* DHCP */

const messageKinds = ["", "Discover", "Offer", "Request", "Decline", "Ack", "Nak", "Release"];
const seconds = (hex: string) => `${parseInt(hex, 16)} seconds`;
const optionKinds: Record<number, [name: string, read?: (hex: string) => string, note?: string]> = {
  1: ["Subnet mask", dotted, "Tells the phone which addresses are on its own network."],
  3: ["Router", dotted, "Where to send everything that is not on this network."],
  6: ["DNS server", dotted, "Who to ask for the addresses of names."],
  50: ["Address wanted", dotted],
  51: ["Lease time", seconds, "How long the address may be used before asking again."],
  53: ["Message kind", (hex) => messageKinds[parseInt(hex, 16)], "Discover, Offer, Request or Ack."],
  54: ["DHCP server", dotted, "Which server this is about, as there may be more than one."],
  55: ["Things to tell me", (hex) => hex.match(/../g)!.map((b) => optionKinds[parseInt(b, 16)]?.[0] ?? `option ${parseInt(b, 16)}`).join(", ")],
};

type Dhcp = {
  reply?: boolean;
  id: number;
  /** The address the phone has now. */
  current?: string;
  offered?: string;
  server?: string;
  hardware: string;
  options: [code: number, hex: string][];
  /** Total size, filled up with zeros. */
  size?: number;
};

export const ipOption = (code: number, ip: string): [number, string] => [code, address(ip)];

export function dhcp({ reply, id, current = "0.0.0.0", offered = "0.0.0.0", server = "0.0.0.0", hardware, options, size = 0 }: Dhcp): Layer {
  const fields = [
    field("Direction", reply ? "02" : "01", reply ? "Reply" : "Request"),
    field("Kind of network", "010600", "Ethernet or Wi-Fi", "Hardware addresses here are 6 bytes long."),
    field("Conversation number", bytes(id, 4), `0x${bytes(id, 4)}`, "A random number the phone chose. Answers carry it, so the phone knows they are for it."),
    field("Seconds and flags", "00000000", "None"),
    field("Address in use", address(current), current, "Filled in only when the phone already has an address."),
    field("Your address", address(offered), offered, "The address the server gives to the phone."),
    field("Next server and relay", address(server) + "00000000", server),
    field("Hardware address", hardware.replaceAll(":", "") + "00".repeat(10), hardware, "Fixed in the network chip, or made up by the phone for each network. It works before there is an IP address."),
    field("Not used", "00".repeat(192), "192 zeros", "Room for names that today's devices do not need."),
    field("Start of options", "63825363", "Always the same", "These four bytes say that options follow."),
    ...options.map(([code, hex]) => {
      const [name, read = () => `${sizeOf(hex)} bytes`, note] = optionKinds[code] ?? [`Option ${code}`];
      return field(name, bytes(code, 1) + bytes(sizeOf(hex), 1) + hex, read(hex), note ?? "An option is its number, its length and then its value.");
    }),
    field("End of options", "ff", "End"),
  ];
  const missing = size - sizeOf(hexOf([{ name: "", fields }]));
  if (missing > 0) fields.push(field("Filling", "00".repeat(missing), `${missing} zeros`));
  return { name: "DHCP", fields };
}

/* HTTP */

/** A request or an answer: its first line, its headers, an empty line and the body. */
export function http(first: string, headers: Record<string, string>, body = ""): Layer {
  const isAnswer = first.startsWith("HTTP/");
  return {
    name: "HTTP",
    fields: [
      field(isAnswer ? "Status line" : "Request line", textToHex(`${first}\r\n`), first, isAnswer ? "The version, a number for the result, and the same in words." : "What to do, with which page, and the version."),
      ...Object.entries(headers).map(([name, value]) => field(name, textToHex(`${name}: ${value}\r\n`), value, "Each line ends with 0d 0a, the end of a line.")),
      field("Empty line", "0d0a", "End of headers", "Everything after this is the body."),
      ...(body ? [field("Body", textToHex(body), body.trim())] : []),
    ],
  };
}

/* TLS */

const suites: Record<string, string> = { "1301": "AES-128-GCM", "1302": "AES-256-GCM", "1303": "ChaCha20-Poly1305", "00ff": "Safe to renegotiate" };
const extensions: Record<number, [name: string, note?: string]> = {
  0: ["Site wanted", "Sent in the open, so people on the way can read it. A newer addition called ECH hides it."],
  10: ["Kinds of key exchange", "Which ways of making a shared key the phone knows."],
  13: ["Kinds of signature", "Which signatures the phone can check."],
  43: ["TLS version", "0304 means TLS 1.3. The older field above must keep saying 1.2."],
  45: ["Key reuse", "How an old key may be used to come back faster."],
  51: ["Public half of the key", "Made fresh for this visit. Anyone may see it."],
};

/** Reads TLS records and names their parts. What is encrypted stays one unreadable part. */
export function tls(hex: string): Layer {
  const fields: Field[] = [];
  let at = 0;
  const take = (size: number) => hex.slice(at, (at += size * 2));
  const peek = (offset: number, size: number) => parseInt(hex.slice(at + offset * 2, at + (offset + size) * 2), 16);
  while (at < hex.length) {
    const kind = peek(0, 1);
    const length = peek(3, 2);
    const end = at + (5 + length) * 2;
    const names: Record<number, string> = { 20: "Old-style notice", 22: "Handshake", 23: "Encrypted" };
    fields.push(field("Record header", take(5), `${names[kind]}, ${length} bytes`, "The kind of record, a version number kept for old equipment, and the length."));
    if (kind === 22) {
      const isClient = peek(0, 1) === 1;
      fields.push(
        field("Message", take(4), isClient ? "Client hello" : "Server hello"),
        field("Old version field", take(2), "Says 1.2", "Some old equipment stops connections with a number it does not know, so this one never changes."),
        field("Random", take(32), "32 random bytes", "Makes every connection different, even between the same two machines."),
        field("Session number", take(1 + peek(0, 1)), "Not used"),
      );
      const list = isClient ? take(2 + peek(0, 2)) : take(2);
      const codes = (isClient ? list.slice(4) : list).match(/.{4}/g)!;
      fields.push(
        field(isClient ? "Ciphers I know" : "Cipher chosen", list, codes.map((code) => suites[code] ?? `0x${code}`).join(", "), "How the data will be encrypted once both sides have the key."),
        field("Compression", take(isClient ? 1 + peek(0, 1) : 1), "None"),
        field("Size of extensions", take(2), `${peek(-2, 2)} bytes`),
      );
      while (at < end) {
        const type = peek(0, 2);
        const [name, note] = extensions[type] ?? [`Extension ${type}`];
        const whole = take(4 + peek(2, 2));
        const value =
          type === 0 ? new TextDecoder().decode(Uint8Array.from(whole.slice(18).match(/../g)!, (b) => parseInt(b, 16)))
          : type === 43 ? "1.3"
          : type === 51 ? "32 bytes, X25519"
          : `${sizeOf(whole)} bytes`;
        fields.push(field(name, whole, value, note));
      }
    } else {
      const isNotice = kind === 20;
      fields.push(
        field(isNotice ? "Notice" : "Encrypted data", take(length), isNotice ? "Does nothing" : "Unreadable without the key", isNotice ? "Only here so that old equipment on the way does not get confused." : "The last bytes are a seal. If anyone changes one bit, it no longer fits."),
      );
    }
  }
  return { name: "TLS", fields };
}
