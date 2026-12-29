export type NodeCategory = "traffic" | "routing" | "compute" | "caching" | "storage";

export type ComponentKind =
  | "client"
  | "dns"
  | "cdn"
  | "rate_limiter"
  | "load_balancer"
  | "api_gateway"
  | "circuit_breaker"
  | "api_server"
  | "worker"
  | "cache"
  | "queue"
  | "dlq"
  | "sql_primary"
  | "read_replica"
  | "sharded_db"
  | "object_store";

export type ComponentSpec = {
  kind: ComponentKind;
  title: string;
  shortName: string;
  category: NodeCategory;
  description: string;
  defaultCapacityRps: number;
  defaultLatencyMs: number;
  costPerReplicaUsd: number;
  supportsReplicas: boolean;
  defaultCacheHitRatio?: number;
  defaultRateLimitRps?: number;
  defaultMaxQueueDepth?: number;
};

export type SimNode = {
  id: string;
  kind: ComponentKind;
  label: string;
  x: number;
  y: number;
  replicas: number;
  capacityRps: number;
  baseLatencyMs: number;
  cacheHitRatio: number;
  rateLimitRps: number;
  maxQueueDepth: number;
  retryCount: number;
};

export type SimEdge = {
  id: string;
  from: string;
  to: string;
  route?: "all" | "reads" | "writes";
};

export type ChaosConfig = {
  incomingRps: number;
  readSharePct: number;
  trafficMultiplier: number;
  killedNodeIds: string[];
  cacheStampede: boolean;
  dbSlowMs: number;
  hotKeySkew: boolean;
};

export type NodeHealth = "healthy" | "warning" | "critical" | "offline" | "idle";

export type NodeMetrics = {
  id: string;
  incomingRps: number;
  servedRps: number;
  droppedRps: number;
  queuedCount: number;
  utilization: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  status: NodeHealth;
  monthlyCostUsd: number;
  isSpof: boolean;
};

export type EdgeFlow = {
  id: string;
  rps: number;
  active: boolean;
  saturated: boolean;
};

export type SimTickResult = {
  totalIncomingRps: number;
  totalServedRps: number;
  totalDroppedRps: number;
  errorRatePct: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  totalMonthlyCostUsd: number;
  spofNodeIds: string[];
  unreachableNodeIds: string[];
  nodeMetrics: Record<string, NodeMetrics>;
  edgeFlows: Record<string, EdgeFlow>;
  nextQueueDepths: Record<string, number>;
  bottleneckNodeId: string | null;
  bottleneckReason: string | null;
};

export type TraceHop = {
  nodeId: string;
  label: string;
  kind: ComponentKind;
  latencyMs: number;
  note: string;
  cacheOutcome?: "HIT" | "MISS";
  failed?: boolean;
};

export type ScenarioSLA = {
  minRps: number;
  maxP99Ms: number;
  maxErrorPct: number;
  maxCostUsd: number;
  forbidSpof: boolean;
};

export type Scenario = {
  slug: string;
  title: string;
  difficulty: "Starter" | "Mid-Level" | "Staff";
  tag: string;
  summary: string;
  brokenReason: string;
  fixHint: string;
  isOpen: boolean;
  sla: ScenarioSLA;
  defaultChaos: ChaosConfig;
  initialNodes: SimNode[];
  initialEdges: SimEdge[];
};

export type Blueprint = {
  slug: string;
  title: string;
  category: string;
  summary: string;
  isBroken: boolean;
  defaultChaos: ChaosConfig;
  nodes: SimNode[];
  edges: SimEdge[];
};

export type SlaCheck = {
  label: string;
  actual: string;
  target: string;
  passed: boolean;
};

export type ScenarioEvaluation = {
  passed: boolean;
  score: number;
  checks: SlaCheck[];
  tick: SimTickResult;
};
