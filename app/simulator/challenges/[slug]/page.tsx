import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SimulatorWorkspace } from "@/components/simulator/workspace";
import { findScenario, needsSimulatorAccount, scenarios } from "@/lib/simulator/scenarios";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return scenarios.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const scenario = findScenario(slug);
  if (!scenario) return {};
  return {
    title: `${scenario.title} — Simulator Challenge`,
    description: scenario.summary,
  };
}

export default async function ChallengeWorkspacePage({ params }: Props) {
  const { slug } = await params;
  const scenario = findScenario(slug) ?? notFound();
  return (
    <SimulatorWorkspace
      mode="challenge"
      title={scenario.title}
      subtitle={`${scenario.tag} · Target ${scenario.sla.minRps.toLocaleString()} RPS, p99 <= ${scenario.sla.maxP99Ms}ms, <= $${scenario.sla.maxCostUsd}/mo`}
      initialNodes={scenario.initialNodes}
      initialEdges={scenario.initialEdges}
      initialChaos={scenario.defaultChaos}
      scenario={scenario}
      locked={needsSimulatorAccount(scenario)}
    />
  );
}
