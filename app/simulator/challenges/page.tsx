import type { Metadata } from "next";
import { ChallengesBrowser } from "@/components/simulator/challenges-browser";
import { needsSimulatorAccount, scenarios } from "@/lib/simulator/scenarios";
import styles from "../simulator.module.css";

export const metadata: Metadata = {
  title: "Outage & Scaling Challenges — System Design Simulator",
  description: "Fix real-world high-traffic crashes, cache stampedes, retry storms, and SPOF bottlenecks to meet target latency and budget SLAs.",
};

export default function ChallengesPage() {
  const gatedSlugs = scenarios.filter(needsSimulatorAccount).map((s) => s.slug);
  return (
    <main className={styles.main}>
      <div>
        <h1>Incident &amp; Scaling Challenges</h1>
        <p className={styles.statLbl}>
          Each challenge drops you into a failing production topology. Inspect the red bottleneck preview, rewire components, and pass every SLA check.
        </p>
      </div>
      <ChallengesBrowser scenarios={scenarios} gatedSlugs={gatedSlugs} />
    </main>
  );
}
