"use client";

import { useEffect, useState } from "react";
import { backend, saveProfile, signOut, type ProfileRow, type User } from "@/lib/backend";
import { explain, Form } from "@/components/form";

const occupations = { student: "A student", developer: "A developer", "changing-career": "Changing career", teacher: "A teacher", other: "Something else" };
const experiences = { new: "New to this", some: "I know some of it", experienced: "Experienced" };

function Choice({ name, label, options, value }: { name: string; label: string; options: Record<string, string>; value?: string | null }) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={value ?? ""}>
        <option value="">Rather not say</option>
        {Object.entries(options).map(([key, words]) => (
          <option key={key} value={key}>
            {words}
          </option>
        ))}
      </select>
    </label>
  );
}

/** What we ask about people. All of it may be left empty. */
export function ProfileFields({ profile }: { profile?: ProfileRow }) {
  return (
    <>
      <Choice name="occupation" label="I am" options={occupations} value={profile?.occupation} />
      <Choice name="experience" label="My experience" options={experiences} value={profile?.experience} />
      <label>
        What do you want to learn for? (optional)
        <input name="goal" maxLength={300} defaultValue={profile?.goal ?? ""} />
      </label>
    </>
  );
}

/** Tables with rows about people, and the column that puts the rows of one person in a fixed order. */
const kept = { profiles: "user_id", visits: "id", events: "id", progress: "lesson", answers: "question", bookmarks: "lesson", study_days: "day" };
const PAGE = 1000; // the most the database gives at once

/** Everything we keep about the person who is signed in, as a file. */
async function download(user: User) {
  const connection = await backend();
  const tables = await Promise.all(
    Object.entries(kept).map(async ([table, key]) => {
      const rows: unknown[] = [];
      for (let isMore = true; isMore; ) {
        const { data, error } = await connection.from(table).select("*").order(key).range(rows.length, rows.length + PAGE - 1);
        if (error) throw error;
        rows.push(...data);
        isMore = data.length === PAGE;
      }
      return [table, rows];
    }),
  );
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ account: user, ...Object.fromEntries(tables) }, null, 2)]));
  link.download = "my-data.json";
  link.click();
  URL.revokeObjectURL(link.href);
}

/** The page of somebody who is signed in. */
export function Profile({ user }: { user: User }) {
  const [profile, setProfile] = useState<ProfileRow | null>();
  const [status, setStatus] = useState("");

  useEffect(() => {
    backend()
      .then((connection) => connection.from("profiles").select("occupation, experience, goal").maybeSingle())
      .then(
        ({ data }) => setProfile(data as ProfileRow | null),
        () => setProfile(null),
      );
  }, []);

  return (
    <>
      <h1>{user.name ? `Hello, ${user.name}` : "Your account"}</h1>
      <p>{user.email}. Every lesson is open to you.</p>
      {profile !== undefined && (
        <section>
          <h2>About you</h2>
          <Form
            button="Save"
            onSend={async (fields) => {
              setStatus("");
              const error = await saveProfile(fields);
              if (error) return explain(error);
              setStatus("Saved.");
            }}
          >
            <ProfileFields profile={profile ?? undefined} />
          </Form>
          <p role="status">{status}</p>
        </section>
      )}
      <section>
        <h2>Your data</h2>
        <Form button="Download everything we keep about me" onSend={() => download(user)} />
        <button type="button" onClick={() => signOut()}>
          Sign out
        </button>
        <details>
          <summary>Delete my account</summary>
          <p>This deletes your account and everything we keep about you. It cannot be undone.</p>
          <Form
            button="Delete it for good"
            onSend={async () => {
              const response = await fetch("/api/account", { method: "DELETE" });
              if (!response.ok) return "Your account could not be deleted. Try again later.";
              await signOut();
            }}
          />
        </details>
      </section>
    </>
  );
}
