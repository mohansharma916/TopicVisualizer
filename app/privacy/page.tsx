import type { Metadata } from "next";
import { siteName } from "@/lib/site";
import styles from "../account/page.module.css";

export const metadata: Metadata = { title: "Privacy", description: `What ${siteName} keeps about you, why, and how to delete it.`, alternates: { canonical: "/privacy" } };

export default function PrivacyPage() {
  return (
    <main className={styles.main}>
      <h1>What we keep about you</h1>
      <section>
        <h2>Without an account</h2>
        <p>
          We record what is done during a visit: pages opened, how long they are looked at, steps, answers to questions, searches, and errors. With
          it we keep the page you came from, your browser and its language, your time zone and the size of your screen.
        </p>
        <p>We do not store a cookie or number on your device for this, so we cannot see that two visits were by the same person. We do not add your name or your IP address to it.</p>
      </section>
      <section>
        <h2>With an account</h2>
        <p>
          We also keep your name, your email address and what you choose to tell us about yourself, your progress, your answers to questions, your
          bookmarks and the days you learned. We connect your visits to your account. Your password is stored only in a form that cannot be read back. A cookie keeps you signed in.
        </p>
      </section>
      <section>
        <h2>When you report a mistake</h2>
        <p>We keep the words you write, so leave out anything private. They stay after you delete your account, but then nothing connects them to you.</p>
      </section>
      <section>
        <h2>Why</h2>
        <p>To let you sign in, and to see which lessons help and where people get stuck. We show no advertising and sell nothing about you.</p>
      </section>
      <section>
        <h2>Your choices</h2>
        <p>On your account page you can download what we keep about you, and delete it together with your account.</p>
        <p>If your browser sends the Global Privacy Control signal, we record nothing about your visits.</p>
      </section>
      <section>
        <h2>Where it is</h2>
        <p>With Amazon Web Services, which stores it for us.</p>
      </section>
    </main>
  );
}
