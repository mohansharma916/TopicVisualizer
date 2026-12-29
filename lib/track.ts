const url = process.env.AMPLIFY_BACKEND_URL;
const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;

type Data = Record<string, string | number | boolean>;
type Happened = { at: string; name: string; path: string; data?: Data };

const MOST = 40; // the database takes 50 at once
const EVERY = 60_000;

/** Kept in memory only, so nothing is stored on the device of somebody who has no account. A reload is a new visit. */
export const visitId = globalThis.crypto?.randomUUID?.() ?? "";
let visit: Record<string, unknown> | undefined;
let waiting: Happened[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

function describeVisit() {
  const search = new URLSearchParams(location.search);
  const campaign = Object.fromEntries([...search].filter(([name]) => name.startsWith("utm_")).map(([name, value]) => [name, value.slice(0, 100)]));
  return {
    id: visitId,
    landing_path: location.pathname.slice(0, 200),
    referrer: document.referrer.slice(0, 300) || null,
    campaign: Object.keys(campaign).length ? campaign : null,
    user_agent: navigator.userAgent.slice(0, 400),
    language: navigator.language,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen: `${screen.width}x${screen.height}`,
    viewport: `${innerWidth}x${innerHeight}`,
  };
}

/** Calls a function of the database that everybody may use, without the client library, which visitors without an account never download. */
export const call = (name: string, values: object) =>
  fetch(`${url}/rest/rpc/${name}`, {
    method: "POST",
    keepalive: true, // lets it finish after the page is closed
    headers: { "content-type": "application/json", apikey: key! },
    body: JSON.stringify(values),
  });

/** Sends what is waiting. */
export async function send() {
  clearTimeout(timer);
  timer = undefined;
  if (waiting.length === 0) return;
  const events = waiting;
  waiting = [];
  await call("record_events", { visit, events }).catch(() => {}); // Counting must never get in the way of learning.
}

/** Records something a visitor did. Nothing is recorded for people whose browser asks not to be tracked. */
export function track(name: string, data?: Data) {
  if (!url || !visitId || (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
  if (!visit) {
    visit = describeVisit();
    addEventListener("pagehide", send);
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && send());
  }
  waiting.push({ at: new Date().toISOString(), name, path: location.pathname, data });
  if (waiting.length >= MOST) send();
  else timer ??= setTimeout(send, EVERY);
}
