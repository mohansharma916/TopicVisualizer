"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useUser } from "@/lib/backend";
import { fetchDesigns, removeSavedDesign, type SavedDesign } from "@/lib/simulator/storage";
import styles from "../simulator.module.css";

export default function SavedDesignsPage() {
  const user = useUser();
  const [designs, setDesigns] = useState<SavedDesign[] | null>(null);

  useEffect(() => {
    let active = true;
    fetchDesigns(user?.id).then((list) => {
      if (active) setDesigns(list);
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  return (
    <main className={styles.main}>
      <div className={styles.sectionHeader}>
        <div>
          <h1>Saved Architectures</h1>
          <p className={styles.statLbl}>
            {user ? "Synced with your signed-in account and browser storage." : "Saved in this browser. Sign in to sync architectures to your account."}
          </p>
        </div>
        <Link href="/simulator/sandbox" className={styles.cta}>
          New Design
        </Link>
      </div>

      {designs === null ? (
        <p className={styles.statLbl}>Loading saved architectures…</p>
      ) : designs.length === 0 ? (
        <div className={styles.card}>
          <h2>No saved designs yet</h2>
          <p className={styles.statLbl}>Open the Free Sandbox or any Challenge and click Save to store topologies here.</p>
          <div className={styles.actions}>
            <Link href="/simulator/sandbox" className={styles.cta}>
              Open Sandbox
            </Link>
          </div>
        </div>
      ) : (
        <div className={styles.grid}>
          {designs.map((d) => (
            <div key={d.id} className={styles.card}>
              <div className={styles.metaRow}>
                <span className={styles.badge}>{d.nodes.length} nodes</span>
                {d.lastScore !== null && <span className={styles.badge} data-tone="open">Score {d.lastScore}%</span>}
              </div>
              <h2>{d.title}</h2>
              <p className={styles.statLbl}>Updated {new Date(d.updatedAt).toLocaleString()}</p>
              <div className={styles.cardActions}>
                <Link href={`/simulator/sandbox?design=${encodeURIComponent(d.id)}`} className={styles.cta}>
                  Open in Canvas
                </Link>
                <button
                  type="button"
                  onClick={async () => {
                    setDesigns(await removeSavedDesign(d.id, user?.id));
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
