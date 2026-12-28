import type { BuildSteps, Exchange, Layer, Lesson, Packet, Step } from "@/lib/lesson";
import type { Entity, Scene, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { leftOf, packetAt, rightOf, ruleTable, topology, type Place } from "../networking";
import { bytes, hexOf, sizeOf, textToHex, udpPacket } from "../packets";

const NODES: Record<string, Place> = {
  supplicant: [-10, 3],
  switch: [-2, 3],
  radius: [6, 0],
  corp: [6, 6.5],
};

const field = (name: string, hex: string, value: string, note?: string) =>
  note ? { name, hex, value, note } : { name, hex, value };

function eapolLayer(type: number, typeName: string, bodyLen: number): Layer {
  return {
    name: "EAPOL (0x888E)",
    fields: [
      field("Version", "02", "802.1X-2004 (2)", "EAP over LAN version."),
      field("EAPOL Type", bytes(type, 1), typeName, "0=EAP-Packet, 1=EAPOL-Start, 2=Logoff."),
      field("Body Length", bytes(bodyLen, 2), `${bodyLen} bytes`, "Length of encapsulated EAP payload."),
    ],
  };
}

function eapLayer(code: number, codeName: string, id: number, eapType: string, payloadText: string): Layer {
  const payloadHex = textToHex(payloadText);
  const len = 4 + (eapType ? 1 : 0) + sizeOf(payloadHex);
  return {
    name: "EAP",
    fields: [
      field("EAP Code", bytes(code, 1), codeName, "1=Request, 2=Response, 3=Success, 4=Failure."),
      field("EAP Id", bytes(id, 1), String(id), "Matches each Request to its Response."),
      field("EAP Length", bytes(len, 2), `${len} bytes`),
      ...(eapType ? [field("EAP Method", eapType, eapType === "01" ? "1 (Identity)" : "13 (EAP-TLS)")] : []),
      ...(payloadText ? [field("EAP Payload", payloadHex, payloadText)] : []),
    ],
  };
}

function radiusLayers(code: number, codeName: string, id: number, attrs: { name: string; value: string }[], eapPayload: Layer): Layer[] {
  const attrFields = attrs.map(({ name, value }) => field(name, textToHex(value), value));
  const eapHex = hexOf([eapPayload]);
  const totalLen = 20 + sizeOf(eapHex) + attrFields.reduce((s, f) => s + sizeOf(f.hex), 0);
  const radius: Layer = {
    name: "RADIUS (UDP/1812)",
    fields: [
      field("RADIUS Code", bytes(code, 1), codeName, "1=Access-Request, 2=Access-Accept, 3=Access-Reject, 11=Challenge."),
      field("Packet Id", bytes(id, 1), String(id)),
      field("Length", bytes(totalLen, 2), `${totalLen} bytes`),
      field("Authenticator", "9a4f1c2e8b7d0311a5c6e7f809102132", "16-byte hash"),
      ...attrFields,
    ],
  };
  return udpPacket({ from: "10.0.0.2", to: "10.0.0.50", fromPort: 49200, toPort: 1812, id: 100 + id }, [radius, eapPayload]);
}

function drawScene({
  portState,
  active,
  pulse,
  packets = [],
  extra = [],
}: {
  portState: "Unauthorized" | "Authorized" | "Rejected";
  active?: keyof typeof NODES;
  pulse?: keyof typeof NODES;
  packets?: { id: string; host: keyof typeof NODES; from: keyof typeof NODES; text: string; tone?: Tone; lost?: boolean; right?: boolean }[];
  extra?: Entity[];
}): Scene {
  const toneOf = (id: keyof typeof NODES): Tone | undefined => (active === id ? "done" : undefined);
  const open = portState === "Authorized";
  return topology(
    [
      { id: "supplicant", piece: "phone", place: NODES.supplicant, name: "Supplicant (Laptop)", tone: toneOf("supplicant"), pulse: pulse === "supplicant" },
      { id: "switch", piece: "gate", place: NODES.switch, name: `Switch (${portState})`, tone: portState === "Rejected" ? "active" : toneOf("switch"), pulse: pulse === "switch" },
      { id: "radius", piece: "server", place: NODES.radius, name: "RADIUS Server (:1812)", tone: toneOf("radius"), pulse: pulse === "radius" },
      { id: "corp", piece: "database", place: NODES.corp, name: "Corp Network", tone: open ? "done" : undefined, down: !open },
    ],
    [
      ["supplicant", "switch", { flow: 1, tone: open ? "done" : "base" }],
      ["switch", "radius", { flow: 1, dashed: true, tone: "done" }],
      ["switch", "corp", { flow: open ? 1 : 0, tone: open ? "done" : "active" }],
    ],
    [
      ...packets.map((p) =>
        packetAt(p.id, p.host, p.from, p.right ? rightOf(NODES[p.host]) : leftOf(NODES[p.host]), p.text, {
          tone: p.tone,
          lost: p.lost,
          size: 0.72,
        }),
      ),
      ...extra,
    ],
  );
}

function buildScenario(identity: string, vlan: number, accept: boolean): { steps: Step[]; exchange: Exchange } {
  const hosts = [
    { id: "supplicant", name: "Supplicant" },
    { id: "switch", name: "Switch (Authenticator)" },
    { id: "radius", name: "RADIUS Server" },
  ];
  const packets: Packet[] = [];
  const push = (p: Packet) => packets.push(p);

  const portTable = (ctrl: string, vlanVal: string, tone: Tone) =>
    ruleTable("port", [-5.5, 11.5], [
      { id: "hdr", cells: ["Switch Port", "Controlled Port", "Uncontrolled Port", "VLAN"], tone: "muted" },
      { id: "p1", cells: ["Gi1/0/12", ctrl, "EAPOL Only", vlanVal], tone },
    ]);

  // 1: Blocked DHCP probe
  push({
    from: "supplicant",
    to: "switch",
    lost: true,
    at: 0,
    short: "DHCP?",
    info: "DHCP Discover dropped (Port Unauthorized)",
    layers: udpPacket({ from: "0.0.0.0", to: "255.255.255.255", fromPort: 68, toPort: 67, id: 1 }, [
      { name: "DHCP", fields: [field("Message", "01", "Discover (blocked by 802.1X PAE)")] },
    ]),
  });

  // 2: EAPOL-Start
  push({
    from: "supplicant",
    to: "switch",
    at: 5,
    short: "Start",
    info: "EAPOL-Start to 01:80:C2:00:00:03",
    layers: [eapolLayer(1, "1 (EAPOL-Start)", 0)],
  });

  // 3: EAP-Request/Identity
  const reqId = eapLayer(1, "1 (Request)", 1, "01", "");
  push({
    from: "switch",
    to: "supplicant",
    at: 10,
    short: "Who?",
    info: "EAP-Request / Identity",
    layers: [eapolLayer(0, "0 (EAP-Packet)", 5), reqId],
  });

  // 4: EAP-Response/Identity
  const respId = eapLayer(2, "2 (Response)", 1, "01", identity);
  push({
    from: "supplicant",
    to: "switch",
    at: 15,
    short: "ID",
    info: `EAP-Response / Identity (${identity})`,
    layers: [eapolLayer(0, "0 (EAP-Packet)", 5 + identity.length), respId],
  });

  // 5: RADIUS Access-Request
  push({
    from: "switch",
    to: "radius",
    at: 20,
    short: "RAD Req",
    info: `RADIUS Access-Request (${identity})`,
    layers: radiusLayers(1, "1 (Access-Request)", 1, [{ name: "User-Name", value: identity }, { name: "NAS-Port", value: "Gi1/0/12" }], respId),
  });

  // 6: RADIUS Access-Challenge (EAP-TLS start)
  const tlsReq = eapLayer(1, "1 (Request)", 2, "0d", "TLS ServerHello + Cert");
  push({
    from: "radius",
    to: "switch",
    at: 35,
    short: "Chal",
    info: "RADIUS Access-Challenge (EAP-TLS)",
    layers: radiusLayers(11, "11 (Access-Challenge)", 1, [{ name: "State", value: "tls-s1" }], tlsReq),
  });

  // 7: Switch relays EAP-Request/TLS to Supplicant
  push({
    from: "switch",
    to: "supplicant",
    at: 40,
    short: "TLS?",
    info: "EAP-Request / EAP-TLS (Server Cert)",
    layers: [eapolLayer(0, "0 (EAP-Packet)", 27), tlsReq],
  });

  // 8: Supplicant sends Client Cert + Verify
  const tlsResp = eapLayer(2, "2 (Response)", 2, "0d", "ClientCert + Verify");
  push({
    from: "supplicant",
    to: "switch",
    at: 50,
    short: "Cert",
    info: "EAP-Response / EAP-TLS (Client Cert)",
    layers: [eapolLayer(0, "0 (EAP-Packet)", 24), tlsResp],
  });

  // 9: Switch relays to RADIUS
  push({
    from: "switch",
    to: "radius",
    at: 55,
    short: "Verify",
    info: "RADIUS Access-Request (Client Cert)",
    layers: radiusLayers(1, "1 (Access-Request)", 2, [{ name: "User-Name", value: identity }], tlsResp),
  });

  // 10 & 11: Accept or Reject
  if (accept) {
    const eapOk = eapLayer(3, "3 (Success)", 2, "", "");
    push({
      from: "radius",
      to: "switch",
      at: 70,
      short: "Accept",
      info: `RADIUS Access-Accept (VLAN ${vlan})`,
      layers: radiusLayers(2, "2 (Access-Accept)", 2, [{ name: "Tunnel-Private-Group-ID", value: `VLAN ${vlan}` }], eapOk),
    });
    push({
      from: "switch",
      to: "supplicant",
      at: 75,
      short: "OK!",
      info: "EAP-Success -> Port Authorized",
      layers: [eapolLayer(0, "0 (EAP-Packet)", 4), eapOk],
    });
    push({
      from: "supplicant",
      to: "switch",
      at: 85,
      short: "DHCP",
      info: `DHCP Discover allowed on VLAN ${vlan}`,
      layers: udpPacket({ from: "0.0.0.0", to: "255.255.255.255", fromPort: 68, toPort: 67, id: 9 }, [
        { name: "DHCP", fields: [field("Message", "01", `Discover (VLAN ${vlan} Open)`)] },
      ]),
    });
  } else {
    const eapFail = eapLayer(4, "4 (Failure)", 2, "", "");
    push({
      from: "radius",
      to: "switch",
      at: 70,
      short: "Reject",
      info: "RADIUS Access-Reject (Invalid Cert)",
      layers: radiusLayers(3, "3 (Access-Reject)", 2, [{ name: "Reply-Message", value: "Auth Failed" }], eapFail),
    });
    push({
      from: "switch",
      to: "supplicant",
      at: 75,
      short: "Fail",
      info: "EAP-Failure -> Port Stays Blocked",
      layers: [eapolLayer(0, "0 (EAP-Packet)", 4), eapFail],
    });
  }

  const steps: Step[] = [
    {
      title: "Link up, Controlled Port blocks all IP traffic",
      text: "A laptop plugs into switch port Gi1/0/12. 802.1X splits the port in two: the Controlled Port stays Blocked (dropping DHCP/ARP/IP), while the Uncontrolled Port admits only EAPOL frames.",
      scene: drawScene({
        portState: "Unauthorized",
        pulse: "switch",
        packets: [{ id: "blk", host: "switch", from: "supplicant", text: "DHCP drop", lost: true }],
        extra: portTable("BLOCKED", "None", "active"),
      }),
      counters: counters({ "Controlled Port": "Blocked", "Uncontrolled Port": "EAPOL 0x888E" }),
      lines: [0],
      sent: 1,
      field: "Message",
    },
    {
      title: "Supplicant initiates with EAPOL-Start",
      text: "The OS supplicant sends an EAPOL-Start frame (EtherType 0x888E) to link-local multicast 01:80:C2:00:00:03—never routed past the switch. The switch responds with EAP-Request/Identity.",
      callout: { kind: "idea", text: "The laptop needs no IP address yet because EAPOL runs directly inside Layer 2 Ethernet." },
      scene: drawScene({
        portState: "Unauthorized",
        active: "supplicant",
        packets: [{ id: "reqid", host: "supplicant", from: "switch", text: "EAP Identity?", tone: "done", right: true }],
      }),
      counters: counters({ EtherType: "0x888E", "Dst MAC": "01:80:C2:00:00:03" }),
      lines: [1, 2],
      sent: 3,
      field: "EAP Code",
    },
    {
      title: "Switch relays EAP inside RADIUS (UDP/1812)",
      text: `The supplicant replies with "${identity}". The switch never verifies credentials itself—it acts as an Authenticator, stripping Ethernet and wrapping the EAP packet inside RADIUS Access-Request over UDP/1812.`,
      scene: drawScene({
        portState: "Unauthorized",
        active: "radius",
        packets: [{ id: "rad1", host: "radius", from: "switch", text: "Access-Req", tone: "done" }],
      }),
      counters: counters({ Identity: identity, "RADIUS Port": "UDP 1812" }),
      lines: [3],
      sent: 5,
      field: "User-Name",
    },
    {
      title: "RADIUS challenges with EAP-TLS certificate",
      text: "RADIUS sends Access-Challenge containing an EAP-TLS ServerHello and server certificate. The switch blindly unwraps RADIUS and forwards the EAP-Request down the physical Ethernet link.",
      scene: drawScene({
        portState: "Unauthorized",
        active: "switch",
        packets: [{ id: "chal", host: "supplicant", from: "switch", text: "EAP-TLS Chal", tone: "done", right: true }],
      }),
      counters: counters({ Method: "EAP-TLS (13)", Switch: "Opaque relay" }),
      lines: [4],
      sent: 7,
      field: "EAP Method",
    },
    {
      title: "Supplicant proves identity via client cert",
      text: "After validating the RADIUS server's certificate, the laptop signs a TLS handshake proof with its own device certificate and returns EAP-Response/TLS through the switch to RADIUS.",
      scene: drawScene({
        portState: "Unauthorized",
        active: "radius",
        packets: [{ id: "cert", host: "radius", from: "switch", text: "Client Cert", tone: "done" }],
      }),
      counters: counters({ Auth: "Mutual TLS", "Private Key": "On TPM/Device" }),
      lines: [4],
      sent: 9,
      field: "EAP Payload",
    },
    {
      title: accept ? `RADIUS Access-Accept unlocks VLAN ${vlan}` : "RADIUS Access-Reject keeps port blocked",
      text: accept
        ? `RADIUS validates the certificate chain and returns Access-Accept with dynamic Tunnel-Private-Group-ID = VLAN ${vlan}. The switch sends EAP-Success and opens the Controlled Port.`
        : "RADIUS rejects the invalid certificate with Access-Reject. The switch sends EAP-Failure and keeps the Controlled Port blocked (or places it in a restricted Guest VLAN).",
      scene: drawScene({
        portState: accept ? "Authorized" : "Rejected",
        active: accept ? "switch" : undefined,
        pulse: accept ? undefined : "switch",
        packets: [{ id: "fin", host: "supplicant", from: "switch", text: accept ? "EAP-Success" : "EAP-Failure", tone: accept ? "done" : "active", right: true }],
        extra: portTable(accept ? "AUTHORIZED" : "BLOCKED", accept ? `VLAN ${vlan}` : "Quarantine", accept ? "done" : "active"),
      }),
      counters: counters({ Result: accept ? "Access-Accept" : "Access-Reject", VLAN: accept ? vlan : "Blocked" }),
      lines: [5, 6],
      sent: 11,
      field: "EAP Code",
    },
  ];

  if (accept) {
    steps.push(
      {
        title: "Failures, MAB fallback, and Guest VLANs",
        text: "Printers or IoT sensors without 802.1X supplicants fall back to MAC Authentication Bypass (MAB) or a restricted Guest VLAN—never full corporate access. Link-down immediately resets the port to Unauthorized.",
        callout: { kind: "watch-out", text: "MAB trusts easily spoofed MAC addresses—isolate MAB devices into tight ACLs." },
        scene: drawScene({
          portState: "Unauthorized",
          pulse: "switch",
          extra: ruleTable("states", [-5.5, 11.5], [
            { id: "h", cells: ["Auth Result", "Port State", "Access"], tone: "muted" },
            { id: "r1", cells: ["Access-Accept", "Authorized", `Corp VLAN ${vlan}`], tone: "done" },
            { id: "r2", cells: ["Access-Reject", "Unauthorized", "Drop / Guest VLAN"], tone: "active" },
            { id: "r3", cells: ["No EAPOL (MAB)", "Fallback", "IoT VLAN (ACL)"] },
          ]),
        }),
        counters: counters({ "Unplug": "Re-blocks port", Fallback: "MAB / Guest" }),
        sent: 11,
      },
      {
        title: "The whole idea",
        text: "802.1X separates physical link-up from network access: the switch blocks all IP traffic until it relays EAPOL (0x888E) over RADIUS (UDP/1812) and receives Access-Accept—opening the Controlled Port into the assigned VLAN.",
        scene: drawScene({
          portState: "Authorized",
          active: "corp",
          packets: [{ id: "okdata", host: "corp", from: "switch", text: `VLAN ${vlan}`, tone: "done" }],
          extra: portTable("AUTHORIZED", `VLAN ${vlan}`, "done"),
        }),
        counters: counters({ Supplicant: "EAPOL", RADIUS: `VLAN ${vlan}` }),
        lines: [6],
        sent: 12,
        field: "Message",
      },
    );
  }

  return { steps, exchange: { hosts, packets } };
}

const initial = buildScenario("alice@corp", 20, true);

export const build: BuildSteps = (values) => {
  const identity = values.identity.trim();
  if (!identity) return { error: "Enter a supplicant identity (e.g. alice@corp)." };
  if (identity.length > 32) return { error: "Identity must be 32 characters or fewer." };
  const vlan = readNumber(values.vlan, "Assigned VLAN ID", 1, 4094);
  if (typeof vlan === "string") return { error: vlan };
  const outcome = values.outcome.trim().toLowerCase();
  if (outcome !== "accept" && outcome !== "reject") return { error: "RADIUS outcome must be accept or reject." };
  return buildScenario(identity, vlan, outcome === "accept");
};

export const lesson: Lesson = {
  subject: "networking",
  slug: "dot1x-network-access",
  title: "802.1X EAP Port Access Control",
  seoTitle: "802.1X Port Authentication: EAPOL & RADIUS Flow",
  description:
    "Follow 802.1X EAP authentication from Supplicant to Authenticator switch to RADIUS server, keeping switch ports blocked until verified.",
  intro:
    "Plugging an Ethernet cable into an office wall jack should not grant instant access to the corporate LAN. IEEE 802.1X keeps the switch port blocked at Layer 2 until a RADIUS server verifies the device's identity via EAP.",
  code: [
    "port.state = UNAUTHORIZED // drop IP/DHCP",
    "supplicant -> switch: EAPOL-Start (0x888E)",
    "switch -> supplicant: EAP-Request/Identity",
    "switch -> radius: Access-Request (UDP:1812)",
    "eap_tls_tunnel: mutual cert / certless auth",
    "if valid: RADIUS Access-Accept + VLAN",
    "port.state = AUTHORIZED // allow data",
  ],
  steps: initial.steps,
  exchange: initial.exchange,
  input: [
    { name: "identity", label: "Supplicant identity", value: "alice@corp" },
    { name: "vlan", label: "Assigned VLAN ID (1-4094)", value: "20" },
    { name: "outcome", label: "RADIUS decision (accept or reject)", value: "accept" },
  ],
  questions: [
    {
      after: "Link up, Controlled Port blocks all IP traffic",
      ask: "How can a device run 802.1X authentication before DHCP has even assigned it an IP address?",
      options: [
        "EAPOL frames (EtherType 0x888E) travel directly over Layer 2 Ethernet to 01:80:C2:00:00:03",
        "The switch temporarily assigns 169.254.0.1 so RADIUS can reach the laptop",
        "The laptop sends DNS queries over port 53 to find the RADIUS server",
      ],
      answer: 0,
      why: "The Uncontrolled Port passes link-local Layer 2 EAPOL frames (0x888E) before any IP address exists.",
    },
    {
      after: "RADIUS challenges with EAP-TLS certificate",
      ask: "What role does the access switch (Authenticator) play during the EAP-TLS exchange?",
      options: [
        "It relays EAP payloads between L2 EAPOL and L3 RADIUS without inspecting the TLS handshake",
        "It holds the private CA key and signs client certificates locally",
        "It terminates the TCP connection from the laptop on port 443",
      ],
      answer: 0,
      why: "The switch simply repackages EAP messages between EAPOL frames and RADIUS UDP/1812 packets; the RADIUS server verifies credentials.",
    },
  ],
  notes: [
    {
      title: "The Three 802.1X Roles",
      list: [
        "Supplicant: endpoint software (OS network stack or WPA3-Enterprise client) requesting access.",
        "Authenticator: Ethernet switch or Wi-Fi AP/controller enforcing the Controlled/Uncontrolled port split.",
        "Authentication Server: RADIUS (UDP/1812) or RadSec (TLS/2083) backend validating identity and returning VLAN/ACL policy.",
      ],
    },
    {
      title: "Why EAP-TLS Beats PEAP-MSCHAPv2",
      paragraphs: [
        "PEAP with MSCHAPv2 relies on reusable user passwords and breaks if the client ignores server certificate validation. EAP-TLS authenticates both server and client using X.509 certificates stored in hardware TPMs.",
      ],
    },
    {
      title: "Dynamic VLANs & Downloadable ACLs",
      paragraphs: [
        "A single RADIUS Access-Accept can push Tunnel-Private-Group-ID (VLAN), Filter-Id, or Cisco dACL attributes—letting one switch port profile serve employees, VoIP phones, and contractors dynamically.",
      ],
    },
  ],
  keywords: [
    "802.1X",
    "EAPOL",
    "RADIUS",
    "EAP-TLS",
    "Authenticator",
    "Supplicant",
    "port security",
  ],
  related: [
    { path: "/networking/macsec-link-encryption", why: "See how 802.1X MKA keys bootstrap wire-speed Layer 2 MACsec encryption." },
    { path: "/networking/vlans-and-802-1q", why: "Learn how switches tag frames into the dynamic VLAN pushed by RADIUS." },
    { path: "/networking/dhcp", why: "Follow the DHCP handshake that runs right after 802.1X authorizes the port." },
  ],
};
