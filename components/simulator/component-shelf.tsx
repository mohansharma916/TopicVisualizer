"use client";

import Link from "next/link";
import { useState } from "react";
import { categoryLabels, componentCatalog } from "@/lib/simulator/catalog";
import type { NodeCategory } from "@/lib/simulator/types";
import styles from "@/app/simulator/simulator.module.css";

const categories = Object.keys(categoryLabels) as NodeCategory[];

/** Tabbed layer explorer for all 16 simulation building blocks without vertical clutter. */
export function ComponentShelf() {
  const [active, setActive] = useState<NodeCategory>("traffic");
  const visible = componentCatalog.filter((c) => c.category === active);

  return (
    <div className={styles.shelfWrap}>
      <div className={styles.shelfTabs} role="tablist" aria-label="Infrastructure layers">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={cat === active}
            data-active={cat === active}
            className={styles.filterBtn}
            onClick={() => setActive(cat)}
          >
            {categoryLabels[cat]}
          </button>
        ))}
      </div>

      <div className={styles.shelfGrid}>
        {visible.map((spec) => (
          <Link key={spec.kind} href="/simulator/sandbox" className={styles.shelfItem}>
            <div className={styles.shelfHead}>
              <strong>{spec.title}</strong>
              <span className={styles.shelfCost}>${spec.costPerReplicaUsd}/mo</span>
            </div>
            <p className={styles.mutedText}>{spec.description}</p>
            <div className={styles.shelfMeta}>
              <span>{spec.defaultCapacityRps.toLocaleString()} rps cap</span>
              <span>{spec.defaultLatencyMs} ms base</span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
