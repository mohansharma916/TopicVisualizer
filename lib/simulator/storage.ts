import { backend } from "@/lib/backend";
import type { ChaosConfig, SimEdge, SimNode } from "./types";

export type SavedDesign = {
  id: string;
  title: string;
  scenarioSlug: string | null;
  nodes: SimNode[];
  edges: SimEdge[];
  chaos: ChaosConfig;
  lastScore: number | null;
  updatedAt: string;
};

export type SolvedScenario = {
  slug: string;
  score: number;
  bestP99Ms: number;
  bestCostUsd: number;
  solvedAt: string;
};

const DESIGNS_KEY = "sim-designs";
const SOLVED_KEY = "sim-solved";

export function readLocalDesigns(): SavedDesign[] {
  try {
    const raw = localStorage.getItem(DESIGNS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalDesign(design: SavedDesign): SavedDesign[] {
  const existing = readLocalDesigns().filter((d) => d.id !== design.id);
  const next = [design, ...existing].slice(0, 30);
  try {
    localStorage.setItem(DESIGNS_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota failures cleanly.
  }
  return next;
}

export function deleteLocalDesign(id: string): SavedDesign[] {
  const next = readLocalDesigns().filter((d) => d.id !== id);
  try {
    localStorage.setItem(DESIGNS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors cleanly.
  }
  return next;
}

export function readLocalSolved(): Record<string, SolvedScenario> {
  try {
    const raw = localStorage.getItem(SOLVED_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function recordLocalSolved(entry: SolvedScenario) {
  const all = readLocalSolved();
  const prev = all[entry.slug];
  all[entry.slug] = {
    slug: entry.slug,
    score: Math.max(prev?.score ?? 0, entry.score),
    bestP99Ms: prev ? Math.min(prev.bestP99Ms, entry.bestP99Ms) : entry.bestP99Ms,
    bestCostUsd: prev ? Math.min(prev.bestCostUsd, entry.bestCostUsd) : entry.bestCostUsd,
    solvedAt: entry.solvedAt,
  };
  try {
    localStorage.setItem(SOLVED_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage errors cleanly.
  }
}

/** Saves a design locally and, when signed in with an active Amplify backend, mirrors it to Postgres. */
export async function persistDesign(design: SavedDesign, userId?: string | null): Promise<{ synced: boolean }> {
  saveLocalDesign(design);
  if (!userId || !process.env.AMPLIFY_BACKEND_URL) return { synced: false };
  try {
    const client = await backend();
    const { error } = await client.from("simulator_designs").upsert(
      {
        id: design.id,
        title: design.title,
        scenario_slug: design.scenarioSlug,
        nodes_json: design.nodes,
        edges_json: design.edges,
        chaos_json: design.chaos,
        last_score: design.lastScore,
        updated_at: design.updatedAt,
      },
      { onConflict: "id" },
    );
    return { synced: !error };
  } catch {
    return { synced: false };
  }
}

/** Loads saved designs from Postgres (merging with local designs when available). */
export async function fetchDesigns(userId?: string | null): Promise<SavedDesign[]> {
  const local = readLocalDesigns();
  if (!userId || !process.env.AMPLIFY_BACKEND_URL) return local;
  try {
    const client = await backend();
    const { data, error } = await client
      .from("simulator_designs")
      .select("id, title, scenario_slug, nodes_json, edges_json, chaos_json, last_score, updated_at")
      .order("updated_at", { ascending: false })
      .limit(30);
    if (error || !Array.isArray(data)) return local;
    const remote: SavedDesign[] = data.map((row) => ({
      id: String(row.id),
      title: String(row.title),
      scenarioSlug: row.scenario_slug ? String(row.scenario_slug) : null,
      nodes: (row.nodes_json ?? []) as SimNode[],
      edges: (row.edges_json ?? []) as SimEdge[],
      chaos: row.chaos_json as ChaosConfig,
      lastScore: typeof row.last_score === "number" ? row.last_score : null,
      updatedAt: String(row.updated_at),
    }));
    const seen = new Set(remote.map((d) => d.id));
    return [...remote, ...local.filter((d) => !seen.has(d.id))];
  } catch {
    return local;
  }
}

export async function removeSavedDesign(id: string, userId?: string | null): Promise<SavedDesign[]> {
  const next = deleteLocalDesign(id);
  if (userId && process.env.AMPLIFY_BACKEND_URL) {
    try {
      await (await backend()).from("simulator_designs").delete().eq("id", id);
    } catch {
      // Local removal already completed.
    }
  }
  return next;
}

export async function persistScenarioScore(entry: SolvedScenario, userId?: string | null) {
  recordLocalSolved(entry);
  if (!userId || !process.env.AMPLIFY_BACKEND_URL) return;
  try {
    await (await backend()).from("simulator_progress").upsert(
      {
        scenario_slug: entry.slug,
        score: entry.score,
        best_p99_ms: Math.round(entry.bestP99Ms),
        best_cost_usd: Math.round(entry.bestCostUsd),
        solved_at: entry.solvedAt,
      },
      { onConflict: "user_id,scenario_slug" },
    );
  } catch {
    // Local score kept safely.
  }
}
