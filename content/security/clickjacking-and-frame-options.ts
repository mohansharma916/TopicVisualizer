import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Entity, Tone } from "@/lib/scene";
import { counters } from "../kit";
import { note, ringStack, theatre } from "../security";

const TARGET_HOST = "bank.example";

const draw = theatre(
  {
    victim: { piece: "phone", place: [-9.5, 4.5], name: "Victim Cursor" },
    decoy: { piece: "server", place: [-1, 1.5], name: "prize-win.test", bad: true },
    bank: { piece: "server", place: [6.5, 4.5], name: "bank.example" },
  },
  [
    ["victim", "decoy"],
    ["decoy", "bank"],
    ["victim", "bank"],
  ],
);

type Ring = { label: string; tone?: Tone; pulse?: boolean };
type FramePolicy = "none" | "sameorigin" | "off";

const stack = (items: Ring[]): Entity[] => ringStack("frame-stack", [-5.4, 11.5], items);

/** Evaluates whether a framing parent is permitted under XFO / CSP frame-ancestors. */
export function evaluateFraming(parentHost: string, policy: FramePolicy): {
  allowed: boolean;
  header: string;
  reason: string;
} {
  const isSameOrigin = parentHost.toLowerCase() === TARGET_HOST;
  if (policy === "none") {
    return {
      allowed: false,
      header: "CSP: frame-ancestors 'none'",
      reason: "Browser blocks all framing, even by same-origin pages.",
    };
  }
  if (policy === "sameorigin") {
    return {
      allowed: isSameOrigin,
      header: "CSP: frame-ancestors 'self'",
      reason: isSameOrigin
        ? "Parent matches bank.example, so framing is allowed."
        : `${parentHost} is cross-origin, so the browser refuses to render the iframe.`,
    };
  }
  return {
    allowed: true,
    header: "(no framing header)",
    reason: `Without frame-ancestors or X-Frame-Options, ${parentHost} can embed bank.example invisibly.`,
  };
}

const steps: Step[] = [
  {
    title: "Framing a site inside another",
    text: "HTML <iframe> lets any webpage embed another site inside a box. Clickjacking (UI redressing) abuses this by hiding the embedded site and tricking the user into clicking it.",
    scene: draw({
      green: ["victim", "bank"],
      props: [
        note("embed0", [2.8, 3], "<iframe> bank", { host: "bank", from: "decoy", tone: "base" }),
        ...stack([
          { label: "Decoy Page", tone: "active" },
          { label: "<iframe> Frame", tone: "base" },
          { label: "bank.example", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Mechanism: "HTML <iframe>", Risk: "UI redressing" }),
  },
  {
    title: "Layer 1: Invisible bank iframe",
    text: "The attacker page prize-win.test embeds bank.example/transfer inside an <iframe> styled with opacity: 0.001 and positioned at the top z-index. The victim cannot see the bank UI at all.",
    scene: draw({
      pulse: ["decoy"],
      props: [
        note("invis-frame", [2.8, 3], "opacity: 0.001", { host: "bank", from: "decoy", tone: "active" }),
        ...stack([
          { label: "Bank Transfer UI", tone: "active" },
          { label: "opacity: 0.001", tone: "active", pulse: true },
          { label: "Top Z-Index", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ "Iframe CSS": "opacity: 0.001", Visible: "Hidden" }),
    lines: [0],
  },
  {
    title: "Layer 2: Fake prize button beneath",
    text: "Underneath the invisible iframe, the attacker renders an enticing 'Claim $500 Prize!' button aligned pixel-for-pixel under the bank's hidden 'Confirm Transfer' button.",
    callout: { kind: "watch-out", text: "Pointer events hit the topmost opaque-or-transparent element—the invisible iframe." },
    scene: draw({
      pulse: ["decoy"],
      props: [
        note("bait-btn", [-5.2, 3], "Claim Prize!", { host: "decoy", from: "victim", tone: "active" }),
        ...stack([
          { label: "Bait: Claim Prize", tone: "base" },
          { label: "Hidden: Pay $500", tone: "active", pulse: true },
          { label: "Aligned Pixel-Exact", tone: "active" },
        ]),
      ],
    }),
    counters: counters({ "User sees": "Claim $500 Prize", "Under cursor": "Confirm Transfer" }),
  },
  {
    title: "The hijacked click hits the bank",
    text: "When the victim clicks 'Claim Prize', the browser routes the click into the invisible top iframe. With the victim's bank cookie attached, bank.example executes the transfer!",
    scene: draw({
      red: ["bank"],
      pulse: ["victim", "bank"],
      props: [
        note("click-hit", [-1.5, 5.8], "click -> Pay $500!", { host: "bank", from: "victim", tone: "active" }),
        ...stack([
          { label: "Victim Click", tone: "active" },
          { label: "Invisible Frame", tone: "active" },
          { label: "Transfer Executed!", tone: "active", pulse: true },
        ]),
      ],
    }),
    counters: counters({ Victim: "Logged in", Outcome: "Unwanted transfer" }),
    lines: [0],
  },
  {
    title: "Why CSRF tokens don't stop this",
    text: "Unlike CSRF, the hidden iframe IS the genuine bank page—complete with its valid CSRF token inside the form—and the user physically clicked it. Token checks pass completely.",
    callout: { kind: "idea", text: "The defense must forbid untrusted sites from framing your pages in the first place." },
    scene: draw({
      red: ["bank"],
      props: [
        note("csrf-ok", [-1.5, 5.8], "valid CSRF + click", { host: "bank", from: "victim", tone: "active" }),
        ...stack([
          { label: "Real Bank Form", tone: "done" },
          { label: "Valid CSRF Token", tone: "done" },
          { label: "Framed by Evil!", tone: "active", pulse: true },
        ]),
      ],
    }),
    counters: counters({ "CSRF Token": "Valid", Click: "Genuine (tricked)" }),
  },
  {
    title: "Legacy fix: X-Frame-Options",
    text: "Sending X-Frame-Options: DENY (or SAMEORIGIN) tells the browser to refuse rendering the page inside a cross-origin frame. However, its ALLOW-FROM syntax is obsolete and ignores nested parent frames.",
    scene: draw({
      green: ["bank"],
      props: [
        note("xfo-blk", [2.8, 3], "XFO: DENY", { host: "decoy", from: "bank", tone: "done" }),
        ...stack([
          { label: "Decoy Page", tone: "base" },
          { label: "XFO: DENY", tone: "done" },
          { label: "Frame Blocked", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Header: "X-Frame-Options", Limit: "No multi-origin list" }),
    lines: [1, 2],
  },
  {
    title: "Modern fix: CSP frame-ancestors",
    text: "Content-Security-Policy: frame-ancestors 'none' (or 'self' https://partner.test) checks every ancestor frame up to the top tab. Even a nested evil wrapper frame cannot smuggle your UI.",
    callout: { kind: "idea", text: "Prefer CSP frame-ancestors over X-Frame-Options; send both for older browsers." },
    scene: draw({
      green: ["victim", "bank"],
      props: [
        note("csp-blk", [2.8, 3], "Blocked by CSP", { host: "decoy", from: "bank", tone: "done" }),
        ...stack([
          { label: "All Ancestors", tone: "base" },
          { label: "CSP Policy", tone: "done" },
          { label: "Frame Refused!", tone: "done" },
          { label: "Bank UI Safe", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Policy: "frame-ancestors 'none'", Scope: "Full ancestor chain" }),
    lines: [3, 4],
  },
  {
    title: "SameSite cookies and re-auth",
    text: "As defense in depth, mark session cookies SameSite=Lax or Strict (so cross-site iframes omit cookies in modern browsers), require re-auth for transfers, and skip fragile JS framebusters.",
    callout: { kind: "cost", text: "JS top != self framebusters can be neutralized with <iframe sandbox> without allow-top-navigation." },
    scene: draw({
      green: ["victim", "bank"],
      props: [
        note("samesite-ok", [-1.5, 5.8], "SameSite + ReAuth", { host: "bank", from: "victim", tone: "done" }),
        ...stack([
          { label: "frame-ancestors", tone: "done" },
          { label: "SameSite Cookie", tone: "done" },
          { label: "Step-Up Auth", tone: "done" },
        ]),
      ],
    }),
    counters: counters({ Cookie: "SameSite=Lax/Strict", Sensitive: "Re-auth required" }),
    lines: [5],
  },
  {
    title: "The whole idea",
    text: "Clickjacking layers an invisible iframe beneath a fake UI to steal real clicks. Block untrusted embedding with CSP frame-ancestors and X-Frame-Options, backed by SameSite cookies and re-authentication.",
    scene: draw({
      green: ["victim", "bank"],
      props: [
        note("done-all", [-1.5, 5.8], "framing blocked", { host: "bank", from: "victim", tone: "done" }),
        ...stack([
          { label: "CSP frame-ancestors", tone: "done" },
          { label: "X-Frame-Options", tone: "done" },
          { label: "SameSite + ReAuth", tone: "done" },
        ]),
      ],
    }),
  },
];

export const build: BuildSteps = ({ parent, policy }) => {
  const cleanParent = parent.trim();
  if (!cleanParent) return { error: "Enter a parent framing site, e.g. prize-win.test or bank.example" };
  if (cleanParent.length > 36) return { error: `Use at most 36 characters (entered ${cleanParent.length}).` };

  const cleanPolicy = policy.trim().toLowerCase();
  if (cleanPolicy !== "none" && cleanPolicy !== "sameorigin" && cleanPolicy !== "off") {
    return { error: "Header policy must be none, sameorigin, or off." };
  }

  const res = evaluateFraming(cleanParent, cleanPolicy);
  const isCrossOrigin = cleanParent.toLowerCase() !== TARGET_HOST;
  const vulnerable = res.allowed && isCrossOrigin;

  return {
    steps: [
      {
        title: `${cleanParent} attempts to embed bank`,
        text: `${cleanParent} opens <iframe src="https://bank.example/transfer"> and inspects bank.example's response headers.`,
        scene: draw({
          props: [
            note("try-emb", [2.8, 3], `iframe from ${cleanParent}`, {
              host: "bank",
              from: "decoy",
              tone: isCrossOrigin ? "active" : "done",
            }),
            ...stack([
              { label: cleanParent, tone: isCrossOrigin ? "active" : "done" },
              { label: "<iframe> Request", tone: "base" },
              { label: TARGET_HOST, tone: "done" },
            ]),
          ],
        }),
        counters: counters({ Parent: cleanParent, Policy: res.header }),
        lines: [0, 3],
      },
      {
        title: res.allowed ? "Iframe renders in browser" : "Browser blocks the iframe",
        text: res.reason,
        scene: draw({
          red: vulnerable ? ["bank"] : [],
          green: vulnerable ? [] : ["victim", "bank"],
          pulse: vulnerable ? ["bank"] : [],
          props: [
            note("try-res", [2.8, 3], res.allowed ? "frame rendered" : "frame blocked", {
              host: "decoy",
              from: "bank",
              tone: vulnerable ? "active" : "done",
            }),
            ...stack(
              vulnerable
                ? [
                    { label: "Bait Button", tone: "base" },
                    { label: "Invisible Bank", tone: "active", pulse: true },
                    { label: "Clickjacked!", tone: "active" },
                  ]
                : [
                    { label: cleanParent, tone: "base" },
                    { label: res.header, tone: "done" },
                    { label: res.allowed ? "Same-Origin OK" : "Blocked!", tone: "done" },
                  ],
            ),
          ],
        }),
        counters: counters({
          Rendered: res.allowed ? "Yes" : "No (blocked)",
          Clickjacking: vulnerable ? "Possible!" : "Prevented",
        }),
        lines: cleanPolicy === "off" ? [0] : [1, 3, 4],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "security",
  slug: "clickjacking-and-frame-options",
  title: "Clickjacking & Frame Ancestors",
  seoTitle: "Clickjacking, X-Frame-Options & CSP frame-ancestors",
  description:
    "See how attackers layer an invisible bank iframe beneath a fake prize button, and how CSP frame-ancestors and X-Frame-Options stop clickjacking.",
  intro:
    "Clickjacking tricks a user into clicking a hidden button on a legitimate site overlaid invisibly above a decoy page. Modern browsers stop it when the target site sends CSP frame-ancestors and X-Frame-Options headers refusing unauthorized framing.",
  code: [
    "// Vulnerable: allows framing by any site",
    "// Legacy defense:",
    "X-Frame-Options: DENY // or SAMEORIGIN",
    "// Modern defense (checks all ancestors):",
    "CSP: frame-ancestors 'none'",
    "// Plus: SameSite cookies & re-auth",
  ],
  steps,
  input: [
    { name: "parent", label: "Framing site (e.g. prize-win.test)", value: "prize-win.test" },
    { name: "policy", label: "Header: none, sameorigin, or off", value: "none" },
  ],
  questions: [
    {
      after: "Why CSRF tokens don't stop this",
      ask: "Why does a CSRF token fail to prevent clickjacking?",
      options: [
        "The framed page is the genuine bank page with its valid CSRF token",
        "Browsers remove CSRF tokens from POST forms inside iframes",
        "Opacity: 0 disables server-side token comparison",
      ],
      answer: 0,
      why: "Unlike CSRF, the request originates from the bank's own framed DOM, so its form already contains a valid token.",
    },
    {
      after: "Modern fix: CSP frame-ancestors",
      ask: "Which header allows only your page itself and https://portal.example to embed your site?",
      options: [
        "Access-Control-Allow-Origin: https://portal.example",
        "Content-Security-Policy: frame-ancestors 'self' https://portal.example",
        "X-Frame-Options: ALLOW-ALL",
      ],
      answer: 1,
      why: "CSP frame-ancestors supports 'self' plus explicit trusted origins and validates the entire ancestor chain.",
    },
  ],
  notes: [
    {
      title: "Why JS framebusters are obsolete",
      paragraphs: [
        "Old scripts checked `if (top !== self) top.location = self.location`. Attackers easily defeat this by adding `<iframe sandbox='allow-scripts allow-forms'>` without `allow-top-navigation`, freezing the redirect while keeping clicks working.",
      ],
    },
    {
      title: "CSP frame-ancestors vs X-Frame-Options",
      list: [
        "`frame-ancestors 'none'` blocks all framing; `'self'` allows same-origin only.",
        "Unlike X-Frame-Options, `frame-ancestors` validates every ancestor frame, not just the top window.",
        "Send `X-Frame-Options: DENY` alongside `frame-ancestors 'none'` for legacy client coverage.",
      ],
    },
    {
      title: "Extra protection for critical buttons",
      list: [
        "Set `SameSite=Lax` or `Strict` on session cookies.",
        "Require password, OTP, or WebAuthn confirmation for irreversible actions.",
      ],
    },
  ],
  keywords: [
    "clickjacking",
    "UI redressing",
    "frame-ancestors",
    "X-Frame-Options",
    "Content-Security-Policy",
    "iframe security",
    "SameSite cookies",
  ],
  related: [
    { path: "/security/cross-site-request-forgery", why: "Compare clickjacking with forged requests that lack user clicks." },
    { path: "/security/security-headers-csp-hsts", why: "Explore the full Content-Security-Policy header alongside HSTS." },
    { path: "/security/cookie-security-attributes", why: "See how SameSite cookies restrict cross-site iframe sessions." },
  ],
};
