"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { explain, Form } from "@/components/form";
import { backend, PROFILE_LATER, refreshUser, safePath, signInPath, useUser } from "@/lib/backend";
import { track } from "@/lib/track";
import { ProfileFields, Profile } from "./profile";
import styles from "./page.module.css";

type Mode = "in" | "up" | "forgot";

const Email = () => (
  <label>
    Email address
    <input name="email" type="email" autoComplete="email" required maxLength={254} />
  </label>
);
const Password = ({ isNew = false }) => (
  <label>
    Password{isNew && ", at least 8 characters"}
    <input name="password" type="password" autoComplete={isNew ? "new-password" : "current-password"} required minLength={isNew ? 8 : undefined} maxLength={128} />
  </label>
);

export function Account() {
  const user = useUser();
  const router = useRouter();
  const search = useSearchParams();
  const [mode, setMode] = useState<Mode>("in");
  const [message, setMessage] = useState<string | null>(null);
  const token = search.get("token");
  const next = safePath(search.get("next"));
  const isLeaving = Boolean(user) && !token && next !== "/";

  // Back to the lesson people came from.
  useEffect(() => {
    if (isLeaving) router.replace(next);
  }, [isLeaving, next, router]);

  if (!process.env.AMPLIFY_BACKEND_URL) return <h1>Accounts are not open yet</h1>;
  if (message)
    return (
      <>
        <h1>Look in your email</h1>
        <p role="status">{message}</p>
        <button type="button" onClick={() => setMessage(null)}>
          Back
        </button>
      </>
    );
  if (token)
    return (
      <>
        <h1>Choose a new password</h1>
        <Form
          button="Save the password"
          onSend={async ({ password }) => {
            const { error } = await (await backend()).auth.resetPassword({ token, newPassword: password });
            if (error) return explain(error);
            router.replace("/account");
          }}
        >
          <Password isNew />
        </Form>
      </>
    );
  if (user === undefined || isLeaving) return <p role="status">One moment</p>;
  if (user) return <Profile key={user.id} user={user} />;

  const change = (to: Mode, words: string) => (
    <button type="button" className={styles.link} onClick={() => setMode(to)}>
      {words}
    </button>
  );
  if (mode === "up")
    return (
      <>
        <h1>Create an account</h1>
        <p>It is free, and opens every lesson.</p>
        <Form
          button="Create my account"
          onSend={async ({ email, password, name, ...profile }) => {
            const { error } = await (await backend()).auth.signUp.email({ email, password, name, callbackURL: `${location.origin}${signInPath(next)}&confirmed=1` });
            if (error) return explain(error);
            track("Signed up");
            // Can only be saved once the address is confirmed, which is when the account starts.
            localStorage.setItem(PROFILE_LATER, JSON.stringify(profile));
            setMessage(`We have sent a link to ${email}. Open it, then sign in.`);
          }}
        >
          <label>
            Name
            <input name="name" autoComplete="name" required maxLength={80} />
          </label>
          <Email />
          <Password isNew />
          <ProfileFields />
          <p className={styles.small}>
            We record how you use the lessons, to make them better. <Link href="/privacy">What we keep, and how to delete it</Link>
          </p>
        </Form>
        {change("in", "I have an account already")}
      </>
    );
  if (mode === "forgot")
    return (
      <>
        <h1>Forgotten your password?</h1>
        <Form
          button="Send me a link"
          onSend={async ({ email }) => {
            const { error } = await (await backend()).auth.requestPasswordReset({ email, redirectTo: `${location.origin}/account` });
            if (error) return explain(error);
            // The same words for an address we do not know, so nobody can find out who has an account.
            setMessage(`If ${email} has an account, a link to choose a new password is on its way.`);
          }}
        >
          <Email />
        </Form>
        {change("in", "Back to signing in")}
      </>
    );
  return (
    <>
      <h1>Sign in</h1>
      {search.has("confirmed") && <p role="status">Your email address is confirmed. Sign in to open every lesson.</p>}
      <Form
        button="Sign in"
        onSend={async ({ email, password }) => {
          const { error } = await (await backend()).auth.signIn.email({ email, password });
          if (error) return explain(error);
          track("Signed in");
          await refreshUser();
        }}
      >
        <Email />
        <Password />
      </Form>
      {change("up", "Create an account")}
      {change("forgot", "I have forgotten my password")}
    </>
  );
}
