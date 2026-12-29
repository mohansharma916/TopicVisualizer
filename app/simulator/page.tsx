import type { Metadata } from "next";
import Link from "next/link";
import { ChallengesBrowser } from "@/components/simulator/challenges-browser";
import { ComponentShelf } from "@/components/simulator/component-shelf";
import { MiniGraph } from "@/components/simulator/mini-graph";
import { ThreeSimulatorHero } from "@/components/simulator/three-hero";
import { runSimulation } from "@/lib/simulator/engine";
import { blueprints, needsSimulatorAccount, scenarios } from "@/lib/simulator/scenarios";
import styles from "./simulator.module.css";

export const metadata: Metadata = {
  title: "System Design Simulator — Build, Break & Scale Distributed Systems",
  description:
    "Interactive 3D & 2D drag-and-drop system design simulator. Wire load balancers, Redis caches, queues, and databases, push 50K RPS flash sales, inject chaos, and track p99 latency.",
};

export default function SimulatorHomePage() {
  const gatedSlugs = scenarios.filter(needsSimulatorAccount).map((s) => s.slug);

  return (
    <main className={styles.main}>
      <section className={styles.introBand}>
        <div className={styles.introTop}>
          <div className={styles.introLead}>
            <h1>Watch an architecture break before production does</h1>
            <p className={styles.leadCopy}>
              Send real RPS through a 3D cluster below to watch bottlenecks light up red, add Redis caches or queues to fix drops, then open the 2D canvas to build and test your own system.
            </p>
          </div>
          <div className={styles.actions}>
            <Link href="/simulator/challenges/startup-monolith-melting" className={styles.cta}>
              Start First Incident
            </Link>
            <Link href="/simulator/sandbox" className={styles.ctaSecondary}>
              Open 2D Drag-and-Drop Canvas
            </Link>
          </div>
        </div>

        <ThreeSimulatorHero />
      </section>

      <section>
        <div className={styles.sectionHeader}>
          <div>
            <h2>Incident Challenges</h2>
            <p>Each incident opens with an overloaded starter topology shown on its preview graph. Rewire and scale it to pass the target SLA.</p>
          </div>
          <Link href="/simulator/challenges" className={styles.sectionLink}>
            Full incident list
          </Link>
        </div>
        <ChallengesBrowser scenarios={scenarios} gatedSlugs={gatedSlugs} />
      </section>

      <section>
        <div className={styles.sectionHeader}>
          <div>
            <h2>Infrastructure Building Blocks</h2>
            <p>Select a layer to inspect real capacity ceilings, base latency, and monthly cloud costs before wiring them in the sandbox.</p>
          </div>
          <Link href="/simulator/sandbox" className={styles.sectionLink}>
            Open 2D sandbox
          </Link>
        </div>
        <ComponentShelf />
      </section>

      <section>
        <div className={styles.sectionHeader}>
          <div>
            <h2>Reference vs. Broken Blueprints</h2>
            <p>Compare healthy multi-tier topologies alongside deliberate anti-patterns you can open directly in the 2D editor.</p>
          </div>
          <Link href="/simulator/blueprints" className={styles.sectionLink}>
            Browse all blueprints
          </Link>
        </div>
        <div className={styles.bpGrid}>
          {blueprints.map((bp) => {
            const tick = runSimulation(bp.nodes, bp.edges, bp.defaultChaos);
            return (
              <Link key={bp.slug} href={`/simulator/sandbox?blueprint=${bp.slug}`} className={styles.card}>
                <MiniGraph nodes={bp.nodes} edges={bp.edges} tick={tick} />
                <div className={styles.metaRow}>
                  <span className={styles.levelTag}>{bp.category}</span>
                  <span className={styles.badge} data-tone={bp.isBroken ? "broken" : "open"}>
                    {bp.isBroken ? "Broken Anti-Pattern" : "Healthy Reference"}
                  </span>
                </div>
                <h3>{bp.title}</h3>
                <p className={styles.mutedText}>{bp.summary}</p>
                <div className={styles.symptomStrip}>
                  <span data-bad={tick.errorRatePct > 2}>
                    {tick.errorRatePct > 0 ? `${tick.errorRatePct}% drops` : "0% drops"} · {Math.round(tick.p99Ms)} ms p99
                  </span>
                  <span>${tick.totalMonthlyCostUsd}/mo</span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </main>
  );
}
