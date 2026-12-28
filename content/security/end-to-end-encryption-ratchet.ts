import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Tone } from "@/lib/scene";
import { counters, readNumber } from "../kit";
import { windowSlots } from "../networking";
import { note, theatre } from "../security";

const TOTAL_MSGS = 6;
const SLOTS_ORIGIN: [number, number] = [-4.2, 11.5];

type SlotLook = { text: string; tone: Tone; height: number; pulse?: boolean };

const draw = theatre(
  {
    alice: { piece: "phone", place: [-9.5, 2], name: "Alice" },
    relay: { piece: "server", place: [0, 2], name: "Chat Relay" },
    bob: { piece: "phone", place: [9.5, 2], name: "Bob" },
    eve: { piece: "phone", place: [0, 7.6], name: "Eve (Tapping)", bad: true },
  },
  [
    ["alice", "relay"],
    ["relay", "bob"],
    ["relay", "eve"],
  ],
);

const slots = (items: SlotLook[]): Entity[] => windowSlots("ratchet", SLOTS_ORIGIN, items);

function makeSlots(stolenAt: number, dhReplyAt: number): SlotLook[] {
  return Array.from({ length: TOTAL_MSGS }, (_, i) => {
    const num = i + 1;
    if (num < stolenAt) return { text: `M${num}:PFS`, tone: "done", height: 0.24 };
    if (num < dhReplyAt) return { text: `M${num}:LEAK`, tone: "active", height: 0.54, pulse: true };
    return { text: `M${num}:HEAL`, tone: "done", height: 0.36 };
  });
}

const steps: Step[] = [
  {
    title: "One shared key loses past and future",
    text: "If Alice and Bob encrypt an entire chat history with one static key, stealing a device once exposes every archived past message and every future message sent afterwards.",
    scene: draw({
      red: ["alice"],
      pulse: ["eve"],
      props: [
        note("stat-msg", [5, 3.2], "Static Key", { host: "bob", from: "alice", tone: "active" }),
        note("stat-copy", [-3.8, 7.6], "Past + Future!", { host: "eve", from: "relay", tone: "active" }),
        ...slots(Array.from({ length: TOTAL_MSGS }, (_, i) => ({ text: `M${i + 1}:LEAK`, tone: "active", height: 0.52, pulse: true }))),
      ],
    }),
    counters: counters({ Key: "Static", Past: "Exposed", Future: "Exposed" }),
    lines: [0],
  },
  {
    title: "X3DH boots the first Root Key",
    text: "Before chatting, Alice combines her identity and ephemeral keys with Bob's uploaded prekey bundle (X3DH) to derive an initial Root Key RK0—even while Bob is offline.",
    scene: draw({
      without: ["eve"],
      green: ["alice", "bob"],
      tunnels: [
        ["alice", "relay"],
        ["relay", "bob"],
      ],
      props: [
        note("x3dh", [5, 3.2], "X3DH -> RK0", { host: "bob", from: "alice", tone: "done" }),
        ...slots(Array.from({ length: TOTAL_MSGS }, (_, i) => ({ text: `M${i + 1}:Wait`, tone: "base", height: 0.36 }))),
      ],
    }),
    counters: counters({ Handshake: "X3DH", "Root Key": "RK0", "Chain Key": "CK0" }),
    lines: [1],
  },
  {
    title: "Symmetric ratchet advances per message",
    text: "Each message feeds the Chain Key into a one-way KDF: KDF(CK) -> (CK_next, MK). Alice encrypts M1 and M2 with MK1 and MK2, then deletes those message keys immediately.",
    callout: { kind: "idea", text: "One-way HKDF prevents deriving MK1 backwards from CK2." },
    scene: draw({
      green: ["alice", "bob"],
      tunnels: [
        ["alice", "relay"],
        ["relay", "bob"],
      ],
      props: [
        note("m2-send", [5, 3.2], "M2 (MK2)", { host: "bob", from: "alice", tone: "done" }),
        ...slots([
          { text: "M1:Gone", tone: "done", height: 0.24 },
          { text: "M2:Gone", tone: "done", height: 0.24 },
          { text: "M3:Wait", tone: "base", height: 0.38 },
          { text: "M4:Wait", tone: "base", height: 0.38 },
          { text: "M5:Wait", tone: "base", height: 0.38 },
          { text: "M6:Wait", tone: "base", height: 0.38 },
        ]),
      ],
    }),
    counters: counters({ Deleted: "MK1, MK2", Active: "CK2", Direction: "One-way KDF" }),
    lines: [2, 3],
  },
  {
    title: "Deleting keys gives Forward Secrecy",
    text: "Now Eve compromises Alice's phone right at M3 and steals CK2. Because MK1 and MK2 were erased and HKDF cannot invert backwards, M1 and M2 stay confidential—Perfect Forward Secrecy (PFS).",
    scene: draw({
      red: ["alice"],
      pulse: ["eve"],
      props: [
        note("steal-ck", [-3.8, 7.6], "Stolen CK2", { host: "eve", from: "relay", tone: "active" }),
        ...slots([
          { text: "M1:PFS", tone: "done", height: 0.24 },
          { text: "M2:PFS", tone: "done", height: 0.24 },
          { text: "M3:LEAK", tone: "active", height: 0.54, pulse: true },
          { text: "M4:Wait", tone: "base", height: 0.38 },
          { text: "M5:Wait", tone: "base", height: 0.38 },
          { text: "M6:Wait", tone: "base", height: 0.38 },
        ]),
      ],
    }),
    counters: counters({ "M1, M2": "Safe (PFS)", "M3": "Exposed", "Recovered CK": "CK2" }),
    lines: [2, 3],
  },
  {
    title: "Symmetric ratchet alone cannot heal",
    text: "Because Eve holds CK2, she runs the same deterministic KDF forward to derive MK3 and MK4! A symmetric-only ratchet never recovers from compromise until fresh randomness enters.",
    callout: { kind: "watch-out", text: "Without a DH ratchet, a single state dump lets a passive eavesdropper read all future messages." },
    scene: draw({
      red: ["alice"],
      pulse: ["eve"],
      props: [
        note("m4-leak", [5, 3.2], "M4 (MK4)", { host: "bob", from: "alice", tone: "active" }),
        note("eve-kdf", [-3.8, 7.6], "KDF -> MK4", { host: "eve", from: "relay", tone: "active" }),
        ...slots([
          { text: "M1:PFS", tone: "done", height: 0.24 },
          { text: "M2:PFS", tone: "done", height: 0.24 },
          { text: "M3:LEAK", tone: "active", height: 0.54, pulse: true },
          { text: "M4:LEAK", tone: "active", height: 0.54, pulse: true },
          { text: "M5:Wait", tone: "base", height: 0.38 },
          { text: "M6:Wait", tone: "base", height: 0.38 },
        ]),
      ],
    }),
    counters: counters({ "Eve computes": "MK3, MK4", Limitation: "No break-in heal" }),
    lines: [2],
  },
  {
    title: "DH ratchet injects fresh entropy",
    text: "Bob replies at M5 and attaches a fresh ephemeral X25519 public key DH_Bob_2. Alice mixes DH(DH_Alice_1, DH_Bob_2) into Root Key RK0 to produce RK1 and a brand-new Chain Key.",
    scene: draw({
      green: ["bob", "alice"],
      tunnels: [
        ["alice", "relay"],
        ["relay", "bob"],
      ],
      props: [
        note("dh-turn", [-5, 3.2], "M5 + DH_Bob_2", { host: "alice", from: "bob", tone: "done" }),
        ...slots([
          { text: "M1:PFS", tone: "done", height: 0.24 },
          { text: "M2:PFS", tone: "done", height: 0.24 },
          { text: "M3:LEAK", tone: "active", height: 0.54 },
          { text: "M4:LEAK", tone: "active", height: 0.54 },
          { text: "M5:HEAL", tone: "done", height: 0.38 },
          { text: "M6:Wait", tone: "base", height: 0.38 },
        ]),
      ],
    }),
    counters: counters({ "New key": "DH_Bob_2", "Root Key": "RK0 -> RK1", "Chain": "Reset" }),
    lines: [4, 5],
  },
  {
    title: "Break-in recovery locks Eve out",
    text: "Eve sees DH_Bob_2 on the wire, but lacks Bob's fresh private key and cannot compute the DH output. M5 and M6 are sealed under RK1—restoring Post-Compromise Security (PCS).",
    callout: { kind: "idea", text: "Each ping-pong reply turns the DH ratchet and heals past key leaks." },
    scene: draw({
      green: ["alice", "bob"],
      tunnels: [
        ["alice", "relay"],
        ["relay", "bob"],
      ],
      props: [
        note("m6-heal", [5, 3.2], "M6 (RK1)", { host: "bob", from: "alice", tone: "done" }),
        note("eve-locked", [-3.8, 7.6], "Locked out!", { host: "eve", from: "relay", tone: "muted" }),
        ...slots(makeSlots(3, 5)),
      ],
    }),
    counters: counters({ "M1-M2": "PFS Safe", "M3-M4": "Leaked", "M5-M6": "Healed (PCS)" }),
    lines: [4, 5, 6],
  },
  {
    title: "Out-of-order messages & key caching",
    text: "If M5 arrives before M4, Bob saves MK4 in a bounded skipped-key map up to MAX_SKIP, decrypts M4 when it arrives, and deletes it. Tradeoff: relay servers still see metadata (who talks when).",
    callout: { kind: "cost", text: "Double Ratchet hides content, not social-graph metadata; sealed sender helps reduce it." },
    scene: draw({
      green: ["alice", "bob"],
      without: ["eve"],
      tunnels: [
        ["alice", "relay"],
        ["relay", "bob"],
      ],
      props: [
        note("skip-msg", [5, 3.2], "N=5, prev=4", { host: "bob", from: "alice", tone: "done" }),
        ...slots(makeSlots(3, 5)),
      ],
    }),
    counters: counters({ "Out-of-order": "MAX_SKIP cache", Metadata: "Relay visible" }),
  },
  {
    title: "The whole idea",
    text: "The Signal Double Ratchet nests a per-message symmetric HKDF ratchet inside a per-turn Diffie-Hellman ratchet. Deleting used message keys gives Forward Secrecy for past messages, while fresh DH turns restore security after a device compromise.",
    scene: draw({
      green: ["alice", "bob"],
      tunnels: [
        ["alice", "relay"],
        ["relay", "bob"],
      ],
      props: [
        note("e2ee-ok", [5, 3.2], "PFS + PCS", { host: "bob", from: "alice", tone: "done" }),
        ...slots(makeSlots(3, 5)),
      ],
    }),
  },
];

export const build: BuildSteps = (values) => {
  const stolenAt = readNumber(values.stolenAt, "Message compromised (1-5)", 1, 5);
  if (typeof stolenAt === "string") return { error: stolenAt };
  const dhReplyAt = readNumber(values.dhReplyAt, "DH reply message (2-6)", 2, 6);
  if (typeof dhReplyAt === "string") return { error: dhReplyAt };

  const pfsCount = Math.max(0, stolenAt - 1);
  const leakedCount = Math.max(0, Math.min(TOTAL_MSGS + 1, dhReplyAt) - stolenAt);
  const healedCount = TOTAL_MSGS - pfsCount - leakedCount;

  return {
    steps: [
      {
        title: `State leaked at message M${stolenAt}`,
        text: `Alice's chain key is stolen at M${stolenAt}. The ${pfsCount} earlier message(s) already erased their single-use MKs, keeping them safe via Forward Secrecy.`,
        scene: draw({
          red: ["alice"],
          pulse: ["eve"],
          props: [
            note("b-leak", [-3.8, 7.6], `Steal CK at M${stolenAt}`, { host: "eve", from: "relay", tone: "active" }),
            ...slots(makeSlots(stolenAt, TOTAL_MSGS + 1)),
          ],
        }),
        counters: counters({ "PFS safe": pfsCount, Compromised: `From M${stolenAt}` }),
        lines: [2, 3],
      },
      {
        title: dhReplyAt > stolenAt ? `DH turn at M${dhReplyAt} heals session` : `DH turn at M${dhReplyAt} before leak`,
        text:
          dhReplyAt > stolenAt
            ? `Bob sends a new ephemeral DH key at M${dhReplyAt}. Messages M${stolenAt}..M${dhReplyAt - 1} (${leakedCount}) leaked via KDF forward tracing, while ${healedCount} post-DH messages heal.`
            : `Because Bob's DH turn happened at M${dhReplyAt} before the M${stolenAt} compromise, messages from M${stolenAt} onward stay exposed until the next DH reply.`,
        scene: draw({
          green: dhReplyAt > stolenAt ? ["alice", "bob"] : ["bob"],
          red: dhReplyAt <= stolenAt ? ["alice"] : [],
          tunnels: [
            ["alice", "relay"],
            ["relay", "bob"],
          ],
          props: [
            note("b-dh", [-5, 3.2], `DH at M${dhReplyAt}`, { host: "alice", from: "bob", tone: "done" }),
            ...slots(makeSlots(stolenAt, dhReplyAt > stolenAt ? dhReplyAt : TOTAL_MSGS + 1)),
          ],
        }),
        counters: counters({
          "PFS Safe": pfsCount,
          Leaked: dhReplyAt > stolenAt ? leakedCount : TOTAL_MSGS - pfsCount,
          "Healed (PCS)": dhReplyAt > stolenAt ? healedCount : 0,
        }),
        lines: [4, 5, 6],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "end-to-end-encryption-ratchet",
  title: "Double Ratchet E2EE Messaging",
  seoTitle: "Double Ratchet E2EE: Forward Secrecy & Recovery",
  description:
    "Explore how Signal's Double Ratchet advances symmetric HKDF chains per message and Diffie-Hellman keys per turn for PFS and break-in recovery.",
  intro:
    "End-to-end encrypted apps cannot rely on one static key because a single device compromise would unlock years of past and future chats. The Double Ratchet pairs per-message symmetric key chains with Diffie-Hellman key turns to protect both history and recovery.",
  code: [
    "enc(static_key, msg)      # Breaks past & future",
    "RK0 = X3DH(IK_A, IK_B, OPK) # Offline bootstrap",
    "CK_next, MK = HKDF(CK)      # Symmetric ratchet",
    "delete(MK)                  # Forward Secrecy",
    "dh_out = DH(DH_A, DH_B_new) # DH ratchet turn",
    "RK_new, CK_new = HKDF(RK, dh_out)",
    "enc(MK, msg)                # Healed after reply",
  ],
  steps,
  input: [
    { name: "stolenAt", label: "Compromise at message # (1-5)", value: "3" },
    { name: "dhReplyAt", label: "DH reply turn at message # (2-6)", value: "5" },
  ],
  questions: [
    {
      after: "Deleting keys gives Forward Secrecy",
      ask: "Why can't an attacker who steals Alice's Chain Key at message 3 decrypt message 1?",
      options: [
        "HKDF is one-way and MK1 was deleted immediately after encrypting message 1",
        "Message 1 was encrypted with Bob's long-term identity public key",
        "The chat relay re-encrypts old messages every minute",
      ],
      answer: 0,
      why: "Forward Secrecy comes from advancing a one-way KDF and erasing prior message keys right after use.",
    },
    {
      after: "Symmetric ratchet alone cannot heal",
      ask: "What breaks the attacker's ability to keep deriving future message keys after stealing a Chain Key?",
      options: [
        "A Diffie-Hellman ratchet step mixing a fresh ephemeral DH key pair into the Root Key",
        "Sending another message along the same sending chain key",
        "Compressing the ciphertext before sending it through the relay",
      ],
      answer: 0,
      why: "Only fresh ephemeral DH entropy—whose private key the attacker does not possess—resets the Root Key and restores Post-Compromise Security.",
    },
  ],
  notes: [
    {
      title: "Forward Secrecy vs Post-Compromise Security",
      list: [
        "Perfect Forward Secrecy (PFS): past messages stay safe even if today's keys are stolen, achieved by deleting used MKs.",
        "Post-Compromise Security (PCS / Break-in Recovery): future messages heal after a compromise once both sides exchange a fresh DH public key.",
      ],
    },
    {
      title: "X3DH Offline Key Agreement",
      paragraphs: [
        "Because messaging recipients may be offline, Bob publishes signed prekeys and one-time prekeys (OPKs) to the relay server. Alice fetches a bundle and runs Extended Triple Diffie-Hellman (X3DH) to compute RK0 before Bob comes online.",
      ],
    },
    {
      title: "What Double Ratchet Does Not Hide",
      paragraphs: [
        "Double Ratchet encrypts message payloads end-to-end, but relay servers still see routing metadata (timestamps, IP addresses, recipient IDs) unless paired with sealed-sender certificates and mixnets or padding.",
      ],
    },
  ],
  keywords: [
    "Double Ratchet",
    "Signal Protocol",
    "end-to-end encryption",
    "forward secrecy",
    "break-in recovery",
    "X3DH",
    "KDF chain",
  ],
  related: [
    { path: "/security/forward-secrecy", why: "Review ephemeral key exchange and why static keys fail forward secrecy." },
    { path: "/security/diffie-hellman-key-exchange", why: "See the core DH math powering each Double Ratchet turn." },
    { path: "/security/man-in-the-middle", why: "Learn why safety numbers / key verification matter during X3DH bootstrap." },
  ],
};
