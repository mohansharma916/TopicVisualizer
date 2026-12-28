import { describe, expect, test } from "vitest";
import { checksum, data, dhcp, dns, hexOf, http, ipOption, tcpPacket, textToHex, tls, udpPacket } from "@/content/packets";
import { recording } from "@/content/tls-recording";
import { send } from "@/content/networking/tcp";
import { respond } from "@/content/networking/http";
import { heard } from "@/content/networking/udp";
import { publicPart } from "@/content/networking/tls";
import { lookup } from "@/content/networking/dns";
import { lessons } from "@/lib/lessons";
import type { BuildSteps, Exchange } from "@/lib/lesson";
import { captures } from "./captures";

describe("building recorded packets again gives the same bytes", () => {
  const ask = { from: "192.168.170.8", to: "192.168.170.20", fromPort: 32795, toPort: 53 };
  const answer = { from: ask.to, to: ask.from, fromPort: 53, toPort: ask.fromPort, ttl: 128, df: false };

  test("DNS question and answer", () => {
    const question = { id: 30144, name: "www.netbsd.org", recursion: true };
    expect(hexOf(udpPacket(ask, [dns(question)]))).toBe(captures.dnsQuestion);
    const record = { name: "www.netbsd.org", type: "A", ttl: 82159, data: "204.152.190.12" } as const;
    const reply = dns({ ...question, response: true, canRecurse: true, answers: [record] });
    expect(hexOf(udpPacket({ ...answer, id: 53241 }, [reply]))).toBe(captures.dnsAnswer);
  });

  test("a DNS answer that lists servers, with shortened names", () => {
    const servers = ["ns-ext.nrt1", "ns-ext.sth1", "ns-ext", "ns-ext.lga1"].map(
      (name) => ({ name: "isc.org", type: "NS", ttl: 3600, data: `${name}.isc.org` }) as const,
    );
    const reply = dns({ id: 8330, name: "isc.org", type: "NS", recursion: true, response: true, canRecurse: true, answers: servers });
    expect(hexOf(udpPacket({ ...answer, toPort: 32797, id: 55543 }, [reply]))).toBe(captures.dnsServers);
  });

  const hardware = "00:0b:82:01:fc:42";
  const client: [number, string] = [61, "01000b8201fc42"];
  const wishes: [number, string] = [55, "0103062a"];
  const toAll = { from: "0.0.0.0", to: "255.255.255.255", fromPort: 68, toPort: 67, ttl: 250, df: false };

  test("DHCP discover and request", () => {
    const discover = dhcp({ id: 0x3d1d, hardware, options: [[53, "01"], client, ipOption(50, "0.0.0.0"), wishes], size: 272 });
    expect(hexOf(udpPacket({ ...toAll, id: 43062 }, [discover]))).toBe(captures.dhcpDiscover);
    const request = dhcp({
      id: 0x3d1e,
      hardware,
      options: [[53, "03"], client, ipOption(50, "192.168.0.10"), ipOption(54, "192.168.0.1"), wishes],
      size: 272,
    });
    expect(hexOf(udpPacket({ ...toAll, id: 43063 }, [request]))).toBe(captures.dhcpRequest);
  });

  test("DHCP offer and acknowledgement", () => {
    const route = { from: "192.168.0.1", to: "192.168.0.10", fromPort: 67, toPort: 68, ttl: 128, df: false };
    const lease: [number, string][] = [ipOption(1, "255.255.255.0"), [58, "00000708"], [59, "00000c4e"], [51, "00000e10"], ipOption(54, "192.168.0.1")];
    const reply = { reply: true, offered: "192.168.0.10", hardware, size: 300 };
    const offer = dhcp({ ...reply, id: 0x3d1d, server: "192.168.0.1", options: [[53, "02"], ...lease] });
    const ack = dhcp({ ...reply, id: 0x3d1e, options: [[53, "05"], [58, "00000708"], [59, "00000c4e"], [51, "00000e10"], ipOption(54, "192.168.0.1"), ipOption(1, "255.255.255.0")] });
    // This server did not fill in its IP checksum, so compare everything but that.
    const withoutSum = (hex: string) => hex.slice(0, 20) + hex.slice(24);
    expect(withoutSum(hexOf(udpPacket({ ...route, id: 1093 }, [offer])))).toBe(withoutSum(captures.dhcpOffer));
    expect(withoutSum(hexOf(udpPacket({ ...route, id: 1094 }, [ack])))).toBe(withoutSum(captures.dhcpAck));
  });

  test("the three packets that open a TCP connection", () => {
    const [from, to] = ["127.0.0.1", "127.0.0.1"];
    const there = { from, to, fromPort: 55920, toPort: 80 };
    const back = { from, to, fromPort: 80, toPort: 55920 };
    const times = "080a4ddc9216";
    const syn = tcpPacket({ ...there, id: 7016 }, { seq: 928549246, flags: ["SYN"], window: 32767, options: `0204400c0402${times}0000000001030302` });
    const synAck = tcpPacket(back, { seq: 930778609, ack: 928549247, flags: ["SYN", "ACK"], window: 32767, options: `0204400c0402${times}4ddc921601030302` });
    const ack = tcpPacket({ ...there, id: 7018 }, { seq: 928549247, ack: 930778610, flags: ["ACK"], window: 8192, options: `0101${times}4ddc9216` });
    expect([syn, synAck, ack].map(hexOf)).toEqual([captures.tcpSyn, captures.tcpSynAck, captures.tcpAck]);
  });

  test("an HTTP request", () => {
    const request = http("HEAD /v4/iuident.cab?0307011208 HTTP/1.1", {
      Accept: "*/*",
      "User-Agent": "Industry Update Control",
      Host: "windowsupdate.microsoft.com",
      Connection: "Keep-Alive",
    });
    const route = { from: "10.0.0.5", to: "207.46.134.94", fromPort: 3267, toPort: 80, ttl: 128, id: 53833 };
    expect(hexOf(tcpPacket(route, { seq: 2818602631, ack: 2111837186, flags: ["PSH", "ACK"] }, [request]))).toBe(captures.http);
  });
});

test("reading TLS records names every byte, in recordings by others and in ours", () => {
  for (const hex of [captures.tlsClientHello, captures.tlsServerHello, ...Object.values(recording)]) expect(hexOf([tls(hex)])).toBe(hex);
  const value = (hex: string, name: string) => tls(hex).fields.find((field) => field.name === name)?.value;
  expect(value(captures.tlsClientHello, "Site wanted")).toBe("server");
  expect(value(captures.tlsClientHello, "Ciphers I know")).toBe("AES-128-GCM, ChaCha20-Poly1305, AES-256-GCM");
  expect(value(captures.tlsServerHello, "Cipher chosen")).toBe("AES-128-GCM");
  expect(value(recording.clientHello, "Site wanted")).toBe("shop.example");
});

test("checksum of an odd number of bytes fills up with a zero", () => {
  expect(checksum("0001f203f4f5f6f7")).toBe(0x220d); // the example in RFC 1071
  expect(checksum("ff")).toBe(checksum("ff00"));
  expect(hexOf([data("é")])).toBe("c3a9");
  expect(textToHex("GET")).toBe("474554");
});

/** Checks a packet as the machine that receives it would, straight from the bytes. */
function receive(hex: string) {
  const at = (offset: number, size: number) => parseInt(hex.slice(offset * 2, (offset + size) * 2), 16);
  expect(at(2, 2)).toBe(hex.length / 2);
  expect(checksum(hex.slice(0, 40))).toBe(0);
  const protocol = at(9, 1);
  const length = hex.length / 2 - 20;
  const pseudo = hex.slice(24, 40) + protocol.toString(16).padStart(4, "0") + length.toString(16).padStart(4, "0");
  expect(checksum(pseudo + hex.slice(40))).toBe(0);
  if (protocol === 17) expect(at(24, 2)).toBe(length);
  else expect(protocol).toBe(6);
}

const talks = lessons.filter((lesson) => lesson.exchange);

describe.each(talks)("$subject/$slug", (lesson) => {
  async function versions(): Promise<{ steps: typeof lesson.steps; exchange: Exchange }[]> {
    const own = { steps: lesson.steps, exchange: lesson.exchange! };
    if (!lesson.input) return [own];
    const { build } = (await import(`../content/${lesson.subject}/${lesson.slug}.ts`)) as { build: BuildSteps };
    const result = build(Object.fromEntries(lesson.input.map(({ name, value }) => [name, value])));
    if ("error" in result) throw new Error(result.error);
    return result.exchange ? [own, { steps: result.steps, exchange: result.exchange }] : [own];
  }

  test("every packet has sound bytes and is sent between known machines, in order", async () => {
    for (const { exchange, steps } of await versions()) {
      const { hosts, packets } = exchange;
      const ids = hosts.map(({ id }) => id);
      packets.forEach((packet, i) => {
        receive(hexOf(packet.layers));
        expect(ids).toEqual(expect.arrayContaining([packet.from, packet.to, ...(packet.also ?? [])]));
        expect(packet.at).toBeGreaterThanOrEqual(packets[i - 1]?.at ?? 0);
        expect(packet.info.length, packet.info).toBeLessThanOrEqual(44);
        expect(packet.short.length, packet.short).toBeLessThanOrEqual(4);
      });
      expect(steps.at(-1)!.sent).toBe(packets.length);
      steps.forEach((step, i) => {
        expect(step.sent).toBeGreaterThanOrEqual(steps[i - 1]?.sent ?? 0);
        if (!step.field) return;
        const fields = packets[step.sent! - 1].layers.flatMap((layer) => layer.fields.map(({ name }) => name));
        expect(fields, `field in "${step.title}"`).toContain(step.field);
      });
    }
  });
});

test("TCP delivers the whole text, whichever piece is lost, and never confirms past a gap", () => {
  const pieces = ["3 cu", "ps o", "f te", "a"];
  for (const lost of [null, 0, 1, 2, 3]) {
    const events = send(pieces, lost, 1);
    const got = new Map<number, string>();
    let last = 0;
    for (const event of events) {
      if (event.kind === "piece") {
        if (!event.lost) [...event.text].forEach((letter, i) => got.set(event.seq + i, letter));
        continue;
      }
      let gap = 1;
      while (got.has(gap)) gap++;
      expect(event.next).toBe(gap);
      expect(event.next).toBeGreaterThanOrEqual(last);
      last = event.next;
    }
    expect([...got].sort(([a], [b]) => a - b).map(([, letter]) => letter).join("")).toBe(pieces.join(""));
    expect(last).toBe(pieces.join("").length + 1);
  }
});

test("UDP leaves gaps, HTTP picks the right number, and a DNS lookup asks three servers", () => {
  expect(heard(["a", "b", "c"], 1)).toBe("a … c");
  expect(["/cups", "/cupz"].map((path) => respond(path).status)).toEqual(["200 OK", "404 Not Found"]);
  expect(respond("/cups", "\"v7\"").status).toBe("304 Not Modified");
  const packets = lookup("example.org", "192.0.2.1");
  expect(packets.filter(({ from }) => from === "resolver").map(({ to }) => to)).toEqual(["root", "ending", "site", "phone"]);
});

test("both sides of a key exchange always get the same key", () => {
  for (let a = 2; a <= 21; a++) {
    expect(BigInt(publicPart(a))).toBe(BigInt(5) ** BigInt(a) % BigInt(23));
    for (let b = 2; b <= 21; b++) expect(publicPart(a, publicPart(b))).toBe(publicPart(b, publicPart(a)));
  }
});
