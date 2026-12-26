import type { Exchange, Layer, Packet, Step } from "@/lib/lesson";
import type { Block, Entity, Scene, Tone } from "@/lib/scene";
import { FLAT, line } from "./kit";
import { machine, message, type Place } from "./machines";
import { hexOf, sizeOf, tcpPacket, type Flag } from "./packets";

/** Addresses from the ranges set aside for examples and for home networks. */
export const PHONE = "192.168.1.23";
export const HOME_ROUTER = "192.168.1.1";
export const RESOLVER = "192.0.2.53";
export const SERVER = "203.0.113.7";

export type Host = { id: string; name: string; piece: NonNullable<Block["piece"]>; place: Place; /** Only passes packets on, so it has no line of its own in the sequence. */ passes?: boolean };
export type Network = { hosts: Host[]; lines: [string, string][] };

export const phone: Host = { id: "phone", name: "your phone", piece: "phone", place: [-8.5, 5] };
export const router: Host = { id: "router", name: "router", piece: "router", place: [-1.5, 5], passes: true };
export const server: Host = { id: "server", name: "web server", piece: "server", place: [6, 5] };
export const phoneToServer: Network = { hosts: [phone, router, server], lines: [["phone", "router"], ["router", "server"]] };

type StepWords = Omit<Step, "scene" | "sent"> & { active?: string; /** Takes the packets off the map. */ quiet?: boolean };

/**
 * Tells a lesson as a list of packets. Each step may add some, and the map is drawn from the ones added last.
 * The packet table and the sequence view use the same list.
 */
export function story({ hosts, lines }: Network) {
  const steps: Step[] = [];
  const packets: Packet[] = [];
  let shown: Packet[] = [];
  const at = (id: string) => hosts.find((host) => host.id === id)!;

  function draw(active?: string): Scene {
    const landed = new Map<string, number>();
    const messages = shown.flatMap((packet) => {
      const n = packets.indexOf(packet);
      const ends = packet.lost ? ["router"] : [packet.to, ...(packet.also ?? [])];
      return ends.map((end, i): Entity => {
        const place = landed.get(end) ?? 0;
        landed.set(end, place + 1);
        const [across, down] = at(end).place;
        const side = at(packet.from).place[0] > across ? 1 : -1;
        const tone: Tone | undefined = packet.lost ? "active" : packet.to === "phone" ? "done" : undefined;
        const block = message(`packet${n}${i ? `-${end}` : ""}`, end, [across + side * (2.5 + place * 1.8), down + 0.4], { text: packet.short, from: packet.from, tone });
        // A lost packet is dropped by the router: it lies flat there.
        return packet.lost ? { ...block, size: [0.8, 0.8, FLAT] } : block;
      });
    });
    return {
      entities: [
        ...hosts.flatMap(({ id, name, piece, place }) => machine(piece, id, place, name, { tone: id === active ? "active" : undefined })),
        ...lines.map(([a, b]) => line(a, b)),
        ...messages,
      ],
    };
  }

  return {
    steps,
    exchange: { hosts: hosts.filter(({ passes }) => !passes).map(({ id, name }) => ({ id, name })), packets } as Exchange,
    step({ active, quiet, ...words }: StepWords, ...sent: Packet[]) {
      packets.push(...sent);
      if (sent.length > 0 || quiet) shown = sent;
      steps.push({ ...words, scene: draw(active), sent: packets.length });
    },
  };
}

/** Builds the TCP packets of two sides that lose nothing, and keeps count of the bytes each has sent. */
export function connection(toPort: number, sent = { phone: 1001, server: 5001 }, fromPort = 50112) {
  let id = 700;
  return (from: "phone" | "server", payload: Layer[], flags: Flag[] = ["PSH", "ACK"]) => {
    const isPhone = from === "phone";
    const route = isPhone ? { from: PHONE, to: SERVER, fromPort, toPort } : { from: SERVER, to: PHONE, fromPort: toPort, toPort: fromPort, ttl: 55 };
    const layers = tcpPacket({ ...route, id: id++ }, { seq: sent[from], ack: sent[isPhone ? "server" : "phone"], flags }, payload);
    sent[from] += sizeOf(hexOf(payload));
    return layers;
  };
}
