import type { BuildSteps, Lesson, Packet } from "@/lib/lesson";
import { counters, count, readNumber } from "../kit";
import { HOME_ROUTER, phone, router, story, type Network } from "../network";
import { bytes, dhcp, ipOption, udpPacket } from "../packets";

const network: Network = {
  hosts: [
    { ...phone, place: [-7.5, 5] },
    { ...router, name: "home router", place: [0, 5], passes: false },
    { id: "tablet", name: "tablet", piece: "phone", place: [7.5, 5] },
  ],
  lines: [["phone", "router"], ["router", "tablet"]],
};
const NOBODY = "0.0.0.0";
const EVERYONE = "255.255.255.255";
const HARDWARE = "3a:5f:0c:21:7e:9b"; // made up, from the range phones use for private addresses
const HOUR = 3600;

function run(address: string, hours: number, isOwn = false) {
  const { step, steps, exchange } = story(network);
  let id = 1;
  const kind = (n: number): [number, string] => [53, bytes(n, 1)];
  const lease: [number, string][] = [
    ipOption(54, HOME_ROUTER),
    [51, bytes(hours * HOUR, 4)],
    ipOption(1, "255.255.255.0"),
    ipOption(3, HOME_ROUTER),
    ipOption(6, HOME_ROUTER),
  ];
  const wishes: [number, string] = [55, "010306"];
  const ask = (at: number, talk: number, short: string, info: string, options: [number, string][], current = NOBODY): Packet => {
    const renews = current !== NOBODY;
    return {
      from: "phone",
      to: "router",
      ...(!renews && { also: ["tablet"] }),
      at,
      short,
      info,
      layers: udpPacket({ from: current, to: renews ? HOME_ROUTER : EVERYONE, fromPort: 68, toPort: 67, id: id++ }, [
        dhcp({ id: talk, hardware: HARDWARE, current, options: [...options, wishes], size: 300 }),
      ]),
    };
  };
  const answer = (at: number, talk: number, short: string, info: string, code: number, current = NOBODY): Packet => ({
    from: "router",
    to: "phone",
    at,
    short,
    info,
    layers: udpPacket({ from: HOME_ROUTER, to: address, fromPort: 67, toPort: 68, id: id++ }, [
      dhcp({ reply: true, id: talk, hardware: HARDWARE, current, offered: address, options: [kind(code), ...lease], size: 300 }),
    ]),
  });
  const [first, second] = [0x7c2a91e4, 0x15d08b37];
  const has = (what: string) => counters({ "The phone's address": what });

  step({
    title: isOwn ? `The router will offer ${address}` : "New here, and no address",
    text: isOwn
      ? `It lends the address for ${count(hours, "hour")}. Follow the four packets and look for your numbers in the bytes.`
      : "You join the Wi-Fi at home. To send a packet, your phone needs an IP address of its own. To get one, it has to ask, which means sending a packet. How can it do that without an address?",
    active: "phone",
    counters: has("none"),
  });
  step(
    {
      title: "Shout to everyone",
      text: `Your phone writes ${NOBODY} as its own address, for “nobody yet”, and sends to ${EVERYONE}, which means “everyone here”. The message is called Discover: is there a DHCP server?`,
      field: "To address",
      lines: [0],
      counters: has("none"),
    },
    ask(0, first, "?", "Discover: who can give me an address?", [kind(1)]),
  );
  if (!isOwn) {
    step({
      title: "Everyone hears it, one answers",
      text: "The tablet gets the packet too, sees that it is no DHCP server, and ignores it. In most homes the router is the server.",
      callout: { kind: "idea", text: "The hardware address in the packet tells the router which device is asking." },
      field: "Hardware address",
      active: "router",
      lines: [0],
      counters: has("none"),
    });
  }
  step(
    {
      title: "An offer",
      text: `The router picks a free address from its list and offers it: ${address}. It holds it back for a moment, so that nobody else gets the same one.`,
      field: "Your address",
      lines: [1],
      counters: has("none"),
    },
    answer(4, first, "IP", `Offer: you could have ${address}`, 2),
  );
  step(
    {
      title: "Yes please, that one",
      text: "Your phone asks for exactly this address, and again tells everyone. If a second server had made an offer too, it now knows that it was not chosen.",
      field: "DHCP server",
      lines: [2],
      counters: has("none"),
    },
    ask(9, first, "yes", `Request: I would like ${address}`, [kind(3), ipOption(50, address), ipOption(54, HOME_ROUTER)]),
  );
  step(
    {
      title: "It is yours, for a while",
      text: `The router writes it down and confirms. The address is only lent, here for ${count(hours, "hour")}. This is called a lease.`,
      callout: { kind: "idea", text: "Discover, Offer, Request, Acknowledge. Remember it as DORA." },
      field: "Lease time",
      lines: [3],
      counters: has(address),
    },
    answer(13, first, "ok", `Ack: ${address} is yours`, 5),
  );
  if (!isOwn) {
    step({
      title: "More than an address",
      text: "The same packet says where to send everything for the internet, the router, and who to ask for names, the DNS server. Nobody has to type any of this in.",
      field: "Router",
      active: "phone",
      lines: [3],
      counters: has(address),
    });
  }
  const half = (hours * HOUR * 1000) / 2;
  step(
    {
      title: "Ask again at half time",
      text: `After half the time your phone asks to keep the address. Now it has one, so it writes to the router directly, and two packets are enough.`,
      field: "Address in use",
      lines: [4],
      counters: has(address),
    },
    ask(half, second, "yes", `Request: may I keep ${address}?`, [kind(3)], address),
    answer(half + 4, second, "ok", `Ack: ${address} is yours`, 5, address),
  );
  if (!isOwn) {
    step({
      title: "When the addresses run out",
      text: "A café may have 200 addresses and 300 visitors in a day. With leases of a week, the list is empty by noon. With leases of an hour, addresses of guests who left come back.",
      callout: { kind: "watch-out", text: "DHCP trusts whoever answers. A second, wrong router plugged in by mistake can break the network." },
      quiet: true,
      active: "router",
      counters: has(address),
    });
    step({
      title: "The whole idea",
      text: "Shout, get an offer, accept it, get it confirmed. The address is lent and not given, so it can be used again. With it come the router and the DNS server, and your phone is online.",
      quiet: true,
      counters: has(address),
    });
  }
  return { steps, exchange };
}

export const build: BuildSteps = ({ last, hours }) => {
  const number = readNumber(last, "The last part of the address", 2, 254);
  if (typeof number === "string") return { error: number };
  const time = readNumber(hours, "The time", 1, 168);
  if (typeof time === "string") return { error: time };
  return run(`192.168.1.${number}`, time, true);
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "dhcp",
  title: "DHCP",
  seoTitle: "How DHCP Works: Discover, Offer, Request, Ack",
  description:
    "See how a phone without an address gets one from the router in four packets: Discover, Offer, Request, Ack. Look inside each, then set your own lease.",
  intro:
    "DHCP gives each device on a network an IP address without any typing. The device shouts to everyone, a server offers a free address, the device asks for it, and the server confirms. The address is lent for a limited time.",
  code: [
    "device to everyone: Discover",
    "server: Offer, a free address",
    "device to everyone: Request, that one",
    "server: Ack, with router, DNS and time",
    "at half time: ask the server to keep it",
  ],
  ...run("192.168.1.23", 24),
  input: [
    { name: "last", label: "Address to give: 192.168.1.…", value: "77" },
    { name: "hours", label: "Hours to lend it", value: "8" },
  ],
  questions: [
    {
      after: "New here, and no address",
      ask: "Your phone does not know who to ask. What can it do?",
      options: ["Wait until it is called", "Ask everyone at once", "Make up an address"],
      answer: 1,
      why: "There is a special address that means “everyone here”.",
    },
    {
      after: "Ask again at half time",
      ask: "A café has 200 addresses and 300 visitors in a day. What helps?",
      options: ["Lend addresses for longer", "Turn off the router", "Lend addresses for a shorter time"],
      answer: 2,
      why: "Then the addresses of guests who have left can be used again soon.",
    },
  ],
  notes: [
    {
      title: "When it does not work",
      list: [
        "An address that starts with 169.254 means that no DHCP server answered. The device made one up, and it only works on the local network.",
        "“Address already in use” means that someone typed in an address by hand that the server also gives out.",
        "Turning Wi-Fi off and on asks again. That is why it so often helps.",
      ],
    },
    {
      title: "Always the same address",
      paragraphs: [
        "A printer or a home server should not move around. In most routers you can reserve an address: the router then always gives the same one to the same hardware address.",
        "Phones often use a different, made-up hardware address for each network, so that they cannot be followed from place to place.",
      ],
    },
    {
      title: "Why the packets are so large",
      paragraphs: [
        "DHCP is built on BOOTP from 1985, and keeps its layout. Almost 200 bytes in each packet are zeros, from the time when a computer without a disk could also ask for the name of a file to start from.",
      ],
    },
    {
      title: "How this lesson was made",
      paragraphs: [
        "The packets follow the real format, checked against a published recording. Real phones ask for a few more settings. Around each packet there is one more layer, Ethernet or Wi-Fi, which carries the hardware addresses that let an answer reach a phone without an IP address.",
      ],
    },
  ],
  keywords: ["dynamic host configuration protocol", "ip address", "lease", "dora", "discover offer request ack", "broadcast", "mac address", "wifi", "router"],
  related: [
    { path: "/networking/dns", why: "What your phone does next: ask the DNS server it was just told about." },
    { path: "/networking/udp", why: "The protocol underneath, which works even without an address." },
  ],
};
