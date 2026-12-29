"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useUser } from "@/lib/backend";
import { runSimulation } from "@/lib/simulator/engine";
import { readLocalSolved, type SolvedScenario } from "@/lib/simulator/storage";
import type { Scenario } from "@/lib/simulator/types";
import { MiniGraph } from "./mini-graph";
import styles from "@/app/simulator/simulator.module.css";

type Props = {
  scenarios: Scenario[];
  gatedSlugs: string[];
};

/** Interactive filterable incident directory with starter failure graphs and clear SLA targets. */
export function ChallengesBrowser({ scenarios, gatedSlugs }: Props) {
  const user = useUser();
  const [difficulty, setDifficulty] = useState<"All" | "Starter" | "Mid-Level" | "Staff">("All");
  const [query, setQuery] = useState("");
  const [solved, setSolved] = useState<Record<string, SolvedScenario>>({});
  const gatedSet = useMemo(() => new Set(gatedSlugs), [gatedSlugs]);

  useEffect(() => {
    const id = setTimeout(() => setSolved(readLocalSolved()), 0);
    return () => clearTimeout(id);
  }, []);

  const evaluated = useMemo(
    () =>
      scenarios.map((s) => ({
        scenario: s,
        tick: runSimulation(s.initialNodes, s.initialEdges, s.defaultChaos),
      })),
    [scenarios],
  );

  const visible = evaluated.filter(({ scenario }) => {
    if (difficulty !== "All" && scenario.difficulty !== difficulty) return false;
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return (
      scenario.title.toLowerCase().includes(q) ||
      scenario.tag.toLowerCase().includes(q) ||
      scenario.summary.toLowerCase().includes(q)
    );
  });

  return (
    <div className={styles.browserWrap}>
      <div className={styles.filterBar}>
        <div className={styles.filterPills} role="group" aria-label="Filter challenges by difficulty">
          {(["All", "Starter", "Mid-Level", "Staff"] as const).map((level) => (
            <button
              key={level}
              type="button"
              className={styles.filterBtn}
              data-active={difficulty === level}
              onClick={() => setDifficulty(level)}
            >
              {level === "All" ? `All (${scenarios.length})` : level}
            </button>
          ))}
        </div>
        <input
          type="search"
          className={styles.searchInput}
          placeholder="Search incidents..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Filter challenges"
        />
      </div>

      <div className={styles.grid}>
        {visible.map(({ scenario: s, tick }) => {
          const isSolved = Boolean(solved[s.slug]);
          const isLocked = gatedSet.has(s.slug) && !user;
          const severity = tick.errorRatePct > 2 ? "critical" : "warning";
          return (
            <Link key={s.slug} href={`/simulator/challenges/${s.slug}`} className={styles.incidentCard} data-severity={severity}>
              <MiniGraph nodes={s.initialNodes} edges={s.initialEdges} tick={tick} />

              <div className={styles.incidentMeta}>
                <span className={styles.levelTag}>{s.difficulty}</span>
                <span className={styles.topicTag}>{s.tag}</span>
                {isSolved ? (
                  <span className={styles.statusOpen}>Passed {solved[s.slug].score}%</span>
                ) : isLocked ? (
                  <span className={styles.statusLock}>Free account</span>
                ) : (
                  <span className={styles.statusOpen}>Open</span>
                )}
              </div>

              <h3>{s.title}</h3>
              <p className={styles.mutedText}>{s.summary}</p>

              <dl className={styles.slaRow}>
                <div>
                  <dt>Current</dt>
                  <dd data-bad="true">{tick.errorRatePct > 0 ? `${tick.errorRatePct}% drops` : `${Math.round(tick.p99Ms)}ms p99`}</dd>
                </div>
                <div>
                  <dt>Target RPS</dt>
                  <dd>{s.sla.minRps.toLocaleString()}</dd>
                </div>
                <div>
                  <dt>Max p99</dt>
                  <dd>{s.sla.maxP99Ms} ms</dd>
                </div>
                <div>
                  <dt>Budget</dt>
                  <dd>${s.sla.maxCostUsd}/mo</dd>
                </div>
              </dl>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
