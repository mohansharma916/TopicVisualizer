import type { Metadata } from "next";
import Link from "next/link";
import styles from "../simulator/simulator.module.css";

export const metadata: Metadata = {
  title: "Server Labs — Interactive Linux, Docker & Kubernetes Troubleshooting",
  description:
    "Interactive break-fix server labs modeled after real production incidents across Linux, Nginx, Docker containers, and Kubernetes clusters.",
};

const plannedTracks = [
  {
    id: "linux",
    title: "Linux & Nginx Outages",
    tag: "Phase 5 Preview",
    summary: "Debug HTTP 502 upstreams, exhausted inodes, deleted open log files holding disk space, and failed systemd services.",
    labs: ["Why Is Nginx Returning 502?", "Disk Full After Deleting Big Logs (lsof)", "Postgres Won't Start After OOM Kill"],
    lessonLink: "/networking/forward-vs-reverse-proxy",
    lessonLabel: "Study Reverse Proxies & 502s first",
  },
  {
    id: "docker",
    title: "Docker Container Break-Fix",
    tag: "Phase 5 Preview",
    summary: "Troubleshoot Exit Code 137 OOM kills, missing bridge network DNS resolution, and broken volume permissions.",
    labs: ["Container Exits Immediately on Boot", "Bridge Network DNS Timed Out", "Cgroup Memory Limit Triggering OOMKilled"],
    lessonLink: "/security/container-escape-namespaces",
    lessonLabel: "Study Container Namespaces & Cgroups",
  },
  {
    id: "kubernetes",
    title: "Kubernetes Cluster Incidents",
    tag: "Phase 5 Preview",
    summary: "Track down ImagePullBackOff, CrashLoopBackOff, empty Service endpoints, CoreDNS failures, and RBAC permission blocks.",
    labs: ["Service Returns Connection Refused", "CoreDNS Pod CrashLoopBackOff", "Pending PVC & Node Taint Starvation"],
    lessonLink: "/networking/kubernetes-cni-and-services",
    lessonLabel: "Study Kubernetes CNI & Services",
  },
];

export default function ServerLabsPage() {
  return (
    <main className={styles.main}>
      <section className={styles.hero}>
        <div>
          <h1>Server Troubleshooting Labs</h1>
          <p>
            Interactive SadServers-style incident labs pairing a live troubleshooting terminal with a visual Machine X-Ray of systemd services, listening ports, disks, and Kubernetes pods.
          </p>
          <div className={styles.actions}>
            <Link href="/simulator" className={styles.cta}>
              Try System Design Simulator Now
            </Link>
            <Link href="/networking" className={styles.ctaSecondary}>
              Review Networking &amp; K8s Lessons
            </Link>
          </div>
        </div>
        <div className={styles.telemetryPreview}>
          <div className={styles.statTile}>
            <span className={styles.statVal}>Split UI</span>
            <span className={styles.statLbl}>Interactive CLI + Live Visual X-Ray</span>
          </div>
          <div className={styles.statTile}>
            <span className={styles.statVal}>Zero Wait</span>
            <span className={styles.statLbl}>Instant Browser Incident Snapshots</span>
          </div>
          <div className={styles.statTile}>
            <span className={styles.statVal}>3 Tracks</span>
            <span className={styles.statLbl}>Linux/DB, Docker, Kubernetes</span>
          </div>
          <div className={styles.statTile}>
            <span className={styles.statVal}>Auto-Check</span>
            <span className={styles.statLbl}>Verify Service Health &amp; Curl Probes</span>
          </div>
        </div>
      </section>

      <div className={styles.grid}>
        {plannedTracks.map((track) => (
          <section key={track.id} id={track.id} className={styles.card}>
            <div className={styles.metaRow}>
              <span className={styles.badge}>{track.tag}</span>
            </div>
            <h2>{track.title}</h2>
            <p className={styles.statLbl}>{track.summary}</p>
            <ul className={styles.statLbl} style={{ paddingLeft: "1.1rem", display: "grid", gap: 4 }}>
              {track.labs.map((lab) => (
                <li key={lab}>{lab}</li>
              ))}
            </ul>
            <Link href={track.lessonLink}>{track.lessonLabel}</Link>
          </section>
        ))}
      </div>
    </main>
  );
}
