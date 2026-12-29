import type { Metadata } from "next";
import Link from "next/link";
import { MiniGraph } from "@/components/simulator/mini-graph";
import { runSimulation } from "@/lib/simulator/engine";
import { blueprints } from "@/lib/simulator/scenarios";
import styles from "../simulator.module.css";

export const metadata: Metadata = {
  title: "Architecture Blueprints — System Design Simulator",
  description: "Explore ready-made resilient architectures and intentionally broken anti-patterns you can load and modify in the 2D simulator.",
};

export default function BlueprintsPage() {
  return (
    <main className={styles.main}>
      <div>
        <h1>Architecture Blueprints</h1>
        <p className={styles.statLbl}>
          Open any ready-made topology directly in the 2D simulator to test scaling limits or dissect why anti-patterns collapse.
        </p>
      </div>
      <div className={styles.grid}>
        {blueprints.map((bp) => {
          const tick = runSimulation(bp.nodes, bp.edges, bp.defaultChaos);
          return (
            <Link key={bp.slug} href={`/simulator/sandbox?blueprint=${bp.slug}`} className={styles.card}>
              <MiniGraph nodes={bp.nodes} edges={bp.edges} tick={tick} />
              <div className={styles.metaRow}>
                <span className={styles.badge} data-tone={bp.isBroken ? "broken" : "open"}>
                  {bp.isBroken ? "Broken Anti-Pattern" : "Healthy Reference"}
                </span>
                <span className={styles.badge}>{bp.category}</span>
              </div>
              <h2>{bp.title}</h2>
              <p className={styles.statLbl}>{bp.summary}</p>
              <div className={styles.symptomStrip}>
                <span data-bad={tick.errorRatePct > 2}>
                  {tick.errorRatePct > 0 ? `${tick.errorRatePct}% drops` : "0% drops"} · {Math.round(tick.p99Ms)}ms p99
                </span>
                <span>${tick.totalMonthlyCostUsd}/mo</span>
              </div>
            </Link>
          );
        })}
      </div>
    </main>
  );
}
