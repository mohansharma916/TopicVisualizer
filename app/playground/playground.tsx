"use client";

import { useState } from "react";
import { Stage } from "@/components/scene/stage";
import { ThemeToggle } from "@/components/theme-toggle";
import { scenes } from "./scenes";
import styles from "./playground.module.css";

export function Playground() {
  const [current, setCurrent] = useState(0);
  const { scene, description } = scenes[current];

  return (
    <main className={styles.main}>
      <h1>Scene playground</h1>
      <div className={styles.stage}>
        <Stage scene={scene} description={description} />
      </div>
      <div className={styles.controls}>
        {scenes.map(({ name }, i) => (
          <button key={name} type="button" aria-pressed={i === current} onClick={() => setCurrent(i)}>
            {name}
          </button>
        ))}
        <ThemeToggle />
      </div>
    </main>
  );
}
