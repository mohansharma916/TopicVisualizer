import { useEffect, useRef } from "react";
import type { Step } from "@/lib/lesson";
import styles from "./timeline.module.css";

type Props = { steps: Step[]; index: number; onGo: (step: number) => void; };

/** Every step by number and name. The current one is kept in the middle when they do not all fit. */
export function Timeline({ steps, index, onGo }: Props) {
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const [box, item] = [list.current!, list.current!.children[index] as HTMLElement];
    box.scrollTo({ left: item.offsetLeft - (box.clientWidth - item.offsetWidth) / 2 });
  }, [index]);

  return (
    <div className={styles.timeline}>
      <ol ref={list}>
        {steps.map(({ title }, i) => (
          <li key={i} data-passed={i < index || undefined}>
            <a
              href={`#step-${i + 1}`}
              title={title}
              aria-current={i === index ? "step" : undefined}
              onClick={(event) => {
                event.preventDefault();
                onGo(i);
              }}
            >
              <span className={styles.hidden}>Step {i + 1}: </span>
              <span className={styles.number} aria-hidden="true">
                {i + 1}
              </span>
              <span className={styles.title}>{title}</span>
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}
