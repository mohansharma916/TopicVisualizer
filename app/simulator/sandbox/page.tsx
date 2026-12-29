import type { Metadata } from "next";
import { SimulatorWorkspace } from "@/components/simulator/workspace";
import { blueprints, findBlueprint } from "@/lib/simulator/scenarios";

export const metadata: Metadata = {
  title: "Free 2D Architecture Sandbox — System Design Simulator",
  description: "Drag and drop load balancers, caches, queues, and databases, wire traffic paths, and test custom QPS and chaos spikes live.",
};

type Props = { searchParams: Promise<{ blueprint?: string; design?: string }> };

export default async function SandboxPage({ searchParams }: Props) {
  const { blueprint: bpSlug, design: designId } = await searchParams;
  const chosen = (bpSlug ? findBlueprint(bpSlug) : undefined) ?? blueprints[0];
  return (
    <SimulatorWorkspace
      mode={bpSlug ? "blueprint" : "sandbox"}
      title={bpSlug ? chosen.title : "Free Architecture Sandbox"}
      subtitle={bpSlug ? chosen.summary : "Drag components onto the 2D grid, connect wires from green handles, and run chaos stress tests."}
      initialNodes={chosen.nodes}
      initialEdges={chosen.edges}
      initialChaos={chosen.defaultChaos}
      designId={designId}
    />
  );
}
