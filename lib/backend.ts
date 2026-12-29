import { useSyncExternalStore } from "react";
import { mergeProgress, readProgress, writeProgress, type Progress } from "./progress";
import { send, track, visitId } from "./track";

const url = process.env.AMPLIFY_BACKEND_URL!;
const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!;

export type User = { id: string; email?: string; name?: string };
export type ProfileRow = { occupation: string | null; experience: string | null; goal: string | null };

/** What somebody told us while signing up, kept until their address is confirmed. */
export const PROFILE_LATER = "profile";

const FLAG = "account"; // set once somebody signs in on this browser, so that nobody else has to download the client
const EVENT = "userchange";

let client: Promise<Awaited<ReturnType<typeof create>>> | undefined;
async function create() {
  const { createClient } = await import("@aws-amplifygen3/backend-client-js");
  return createClient(url, key, {
    auth: {
      // The way it has to work on Amplify, where the backend has an address of its own. On our own computer too, so that we test what people use.
      authMode: "token",
      // In a cookie, because our own server must see who is signed in before it sends a lesson.
      sessionStore: "cookie",
    },
  });
}
/** The connection to accounts and data. Only for browser code. */
export function backend() {
  client ??= create();
  // Do not keep a failure: the next call tries again.
  client.catch(() => (client = undefined));
  return client;
}

/** `undefined` until it is known, `null` when signed out. */
let user: User | null | undefined;
let asked: Promise<void> | undefined;

function set(next: User | null) {
  user = next;
  dispatchEvent(new Event(EVENT));
}

/** Asks who is signed in, for example after signing in. */
export const refreshUser = () => (asked = ask());

async function ask() {
  try {
    const connection = await backend();
    const { data } = await connection.auth.getSession();
    if (data.session) {
      // Somebody else was signed in here and never signed out: their progress is not ours.
      const before = localStorage.getItem(FLAG);
      if (before && before !== data.session.user.id) writeProgress({});
      localStorage.setItem(FLAG, data.session.user.id);
      // The visit must be there before it can be claimed. Nobody waits for it: counting must never keep people out.
      send().then(() => connection.rpc("claim_visit", { visit: visitId }), () => {});
      const later = localStorage.getItem(PROFILE_LATER);
      if (later) {
        try {
          if (!(await saveProfile(JSON.parse(later)))) localStorage.removeItem(PROFILE_LATER);
        } catch {
          localStorage.removeItem(PROFILE_LATER);
        }
      }
    }
    set(data.session?.user ?? null);
  } catch {
    set(null); // No connection. The open lessons still work.
  }
}

/** Saves what people tell us about themselves. Gives back the problem, if there is one. */
export async function saveProfile({ occupation, experience, goal }: Record<string, string>) {
  const row = { occupation: occupation || null, experience: experience || null, goal: goal || null, updated_at: new Date().toISOString() };
  const { error } = await (await backend()).from("profiles").upsert(row, { onConflict: "user_id" });
  return error;
}

function subscribe(onChange: () => void) {
  addEventListener(EVENT, onChange);
  if (!asked) {
    let mayHaveAccount = false;
    try {
      mayHaveAccount = localStorage.getItem(FLAG) !== null;
    } catch {
      // Storage can be blocked; then nobody can stay signed in either.
    }
    // Links in emails open the home page with a mark in the address. The client reads it, and then opens the page we asked for.
    if (url && (mayHaveAccount || location.search.includes("amplifygen3_"))) refreshUser();
    else {
      asked = Promise.resolve();
      user = null;
      queueMicrotask(onChange);
    }
  }
  return () => removeEventListener(EVENT, onChange);
}

/** Who is signed in: `undefined` until it is known, `null` for nobody. */
export const useUser = () => useSyncExternalStore(subscribe, () => user, () => undefined);

/** What the account knows about progress, as of the last time we asked or told it. */
let known: Progress = {};

/** Sends the progress that the account does not have yet. */
export async function push() {
  const lessons = Object.entries(readProgress())
    .filter(([id, ours]) => (["step", "furthest", "total", "done", "at"] as const).some((key) => ours[key] !== known[id]?.[key]))
    .map(([lesson, ours]) => ({ lesson, ...ours, at: new Date(ours.at).toISOString() }));
  if (!user || lessons.length === 0) return;
  const sent = readProgress();
  const { error } = await (await backend()).rpc("save_progress", { lessons, day: today() });
  if (!error) known = sent;
}

/** Brings the progress of this browser and of the account together. */
export async function pull() {
  const { data, error } = await (await backend()).from("progress").select("lesson, step, furthest, total, done, at");
  if (error) return; // The browser still has its own, and the next page asks again.
  known = Object.fromEntries((data as (Progress[string] & { lesson: string; at: string })[]).map(({ lesson, at, ...rest }) => [lesson, { ...rest, at: Date.parse(at) }]));
  writeProgress(mergeProgress(readProgress(), known));
  await push();
}

/** The date where the learner is, as 2026-12-31. */
export const today = () => new Date().toLocaleDateString("en-CA");

/** Remembers the first answer to a question, for people with an account. */
export async function saveAnswer(question: string, wasRight: boolean) {
  await asked; // People can be faster than the answer to who they are.
  if (user) await (await backend()).rpc("save_answer", { question, was_right: wasRight, day: today() });
}

export async function signOut() {
  // Save the last steps first, but do not wait long: signing out matters more.
  await Promise.race([push().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 3000))]);
  track("Signed out");
  try {
    await (await backend()).auth.signOut();
  } finally {
    localStorage.removeItem(FLAG);
    writeProgress({}); // This can be a computer that others use too.
    set(null);
  }
}

/** Only addresses on this site: a link from elsewhere must not send people away after signing in. */
export const safePath = (path: string | null) => (path && /^\/(?![/\\])/.test(path) ? path : "/");

export const signInPath = (path: string) => `/account?next=${encodeURIComponent(path)}`;
