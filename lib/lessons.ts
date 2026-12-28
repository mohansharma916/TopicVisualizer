import { lesson as agentMemory } from "@/content/ai/agent-memory";
import { lesson as aiAgents } from "@/content/ai/ai-agents";
import { lesson as attention } from "@/content/ai/attention";
import { lesson as chunkingForRag } from "@/content/ai/chunking-for-rag";
import { lesson as contextWindow } from "@/content/ai/context-window";
import { lesson as diffusionModels } from "@/content/ai/diffusion-models";
import { lesson as embeddings } from "@/content/ai/embeddings";
import { lesson as fineTuning } from "@/content/ai/fine-tuning";
import { lesson as guardrailsAndPii } from "@/content/ai/guardrails-and-pii";
import { lesson as hallucinationsAndGrounding } from "@/content/ai/hallucinations-and-grounding";
import { lesson as howAModelLearns } from "@/content/ai/how-a-model-learns";
import { lesson as howAnLlmWrites } from "@/content/ai/how-an-llm-writes";
import { lesson as humanInTheLoop } from "@/content/ai/human-in-the-loop";
import { lesson as hybridSearchAndReranking } from "@/content/ai/hybrid-search-and-reranking";
import { lesson as kvCache } from "@/content/ai/kv-cache";
import { lesson as langchain } from "@/content/ai/langchain";
import { lesson as langgraph } from "@/content/ai/langgraph";
import { lesson as llmAsAJudge } from "@/content/ai/llm-as-a-judge";
import { lesson as loraFineTuning } from "@/content/ai/lora-fine-tuning";
import { lesson as mixtureOfExperts } from "@/content/ai/mixture-of-experts";
import { lesson as modelContextProtocol } from "@/content/ai/model-context-protocol";
import { lesson as modelRouting } from "@/content/ai/model-routing";
import { lesson as multimodalModels } from "@/content/ai/multimodal-models";
import { lesson as neuralNetworks } from "@/content/ai/neural-networks";
import { lesson as promptInjection } from "@/content/ai/prompt-injection";
import { lesson as quantization } from "@/content/ai/quantization";
import { lesson as reasoningModels } from "@/content/ai/reasoning-models";
import { lesson as retrievalAugmentedGeneration } from "@/content/ai/retrieval-augmented-generation";
import { lesson as rlhfAndDpo } from "@/content/ai/rlhf-and-dpo";
import { lesson as samplingTopKTopP } from "@/content/ai/sampling-top-k-top-p";
import { lesson as semanticCaching } from "@/content/ai/semantic-caching";
import { lesson as severalAgents } from "@/content/ai/several-agents";
import { lesson as speculativeDecoding } from "@/content/ai/speculative-decoding";
import { lesson as structuredOutput } from "@/content/ai/structured-output";
import { lesson as testingAiAnswers } from "@/content/ai/testing-ai-answers";
import { lesson as tokens } from "@/content/ai/tokens";
import { lesson as trainingAnLlm } from "@/content/ai/training-an-llm";
import { lesson as vectorSearch } from "@/content/ai/vector-search";
import { lesson as writingPrompts } from "@/content/ai/writing-prompts";
import { lesson as arrays } from "@/content/algorithms/arrays";
import { lesson as bigO } from "@/content/algorithms/big-o";
import { lesson as binarySearch } from "@/content/algorithms/binary-search";
import { lesson as binarySearchTree } from "@/content/algorithms/binary-search-tree";
import { lesson as binaryTreeTraversal } from "@/content/algorithms/binary-tree-traversal";
import { lesson as breadthFirstSearch } from "@/content/algorithms/breadth-first-search";
import { lesson as depthFirstSearch } from "@/content/algorithms/depth-first-search";
import { lesson as dijkstra } from "@/content/algorithms/dijkstra";
import { lesson as graphBasics } from "@/content/algorithms/graph-basics";
import { lesson as hashTable } from "@/content/algorithms/hash-table";
import { lesson as heap } from "@/content/algorithms/heap";
import { lesson as heapSort } from "@/content/algorithms/heap-sort";
import { lesson as insertionSort } from "@/content/algorithms/insertion-sort";
import { lesson as linkedList } from "@/content/algorithms/linked-list";
import { lesson as mergeSort } from "@/content/algorithms/merge-sort";
import { lesson as minimumSpanningTree } from "@/content/algorithms/minimum-spanning-tree";
import { lesson as prefixSums } from "@/content/algorithms/prefix-sums";
import { lesson as queue } from "@/content/algorithms/queue";
import { lesson as quickSort } from "@/content/algorithms/quick-sort";
import { lesson as recursion } from "@/content/algorithms/recursion";
import { lesson as slidingWindow } from "@/content/algorithms/sliding-window";
import { lesson as stack } from "@/content/algorithms/stack";
import { lesson as topologicalSort } from "@/content/algorithms/topological-sort";
import { lesson as trie } from "@/content/algorithms/trie";
import { lesson as twoPointers } from "@/content/algorithms/two-pointers";
import { lesson as unionFind } from "@/content/algorithms/union-find";
import { lesson as autoScaling } from "@/content/aws/auto-scaling";
import { lesson as ecs } from "@/content/aws/ecs";
import { lesson as iam } from "@/content/aws/iam";
import { lesson as lambda } from "@/content/aws/lambda";
import { lesson as regionsAndZones } from "@/content/aws/regions-and-zones";
import { lesson as s3 } from "@/content/aws/s3";
import { lesson as vpc } from "@/content/aws/vpc";
import { lesson as capacitorCharging } from "@/content/electronics/capacitor-charging";
import { lesson as closedLoop } from "@/content/electronics/closed-loop";
import { lesson as ledAndResistor } from "@/content/electronics/led-and-resistor";
import { lesson as ohmsLaw } from "@/content/electronics/ohms-law";
import { lesson as seriesAndParallel } from "@/content/electronics/series-and-parallel";
import { lesson as transistorSwitch } from "@/content/electronics/transistor-switch";
import { lesson as voltageDivider } from "@/content/electronics/voltage-divider";
import { lesson as dhcp } from "@/content/networking/dhcp";
import { lesson as dns } from "@/content/networking/dns";
import { lesson as http } from "@/content/networking/http";
import { lesson as tcp } from "@/content/networking/tcp";
import { lesson as tls } from "@/content/networking/tls";
import { lesson as udp } from "@/content/networking/udp";
import { lesson as accessControl } from "@/content/security/access-control";
import { lesson as crossSiteRequestForgery } from "@/content/security/cross-site-request-forgery";
import { lesson as crossSiteScripting } from "@/content/security/cross-site-scripting";
import { lesson as digitalSignatures } from "@/content/security/digital-signatures";
import { lesson as firewalls } from "@/content/security/firewalls";
import { lesson as manInTheMiddle } from "@/content/security/man-in-the-middle";
import { lesson as passwordHashing } from "@/content/security/password-hashing";
import { lesson as phishingAndPasskeys } from "@/content/security/phishing-and-passkeys";
import { lesson as publicKeyEncryption } from "@/content/security/public-key-encryption";
import { lesson as rateLimiting } from "@/content/security/rate-limiting";
import { lesson as sessions } from "@/content/security/sessions";
import { lesson as sqlInjection } from "@/content/security/sql-injection";
import { lesson as supplyChainAttacks } from "@/content/security/supply-chain-attacks";
import { lesson as twoFactorCodes } from "@/content/security/two-factor-codes";
import { lesson as apiGateway } from "@/content/system-design/api-gateway";
import { lesson as apiStyles } from "@/content/system-design/api-styles";
import { lesson as backpressure } from "@/content/system-design/backpressure";
import { lesson as bloomFilters } from "@/content/system-design/bloom-filters";
import { lesson as caching } from "@/content/system-design/caching";
import { lesson as capTheorem } from "@/content/system-design/cap-theorem";
import { lesson as capacityEstimates } from "@/content/system-design/capacity-estimates";
import { lesson as cdn } from "@/content/system-design/cdn";
import { lesson as chatSystem } from "@/content/system-design/chat-system";
import { lesson as consensusAndLeaderElection } from "@/content/system-design/consensus-and-leader-election";
import { lesson as consistentHashing } from "@/content/system-design/consistent-hashing";
import { lesson as deadLetterQueues } from "@/content/system-design/dead-letter-queues";
import { lesson as distributedLocks } from "@/content/system-design/distributed-locks";
import { lesson as distributedTracing } from "@/content/system-design/distributed-tracing";
import { lesson as failoverAndHighAvailability } from "@/content/system-design/failover-and-high-availability";
import { lesson as howARequestTravels } from "@/content/system-design/how-a-request-travels";
import { lesson as idempotency } from "@/content/system-design/idempotency";
import { lesson as indexes } from "@/content/system-design/indexes";
import { lesson as latencyAndThroughput } from "@/content/system-design/latency-and-throughput";
import { lesson as loadBalancing } from "@/content/system-design/load-balancing";
import { lesson as messageQueues } from "@/content/system-design/message-queues";
import { lesson as newsFeed } from "@/content/system-design/news-feed";
import { lesson as notificationSystem } from "@/content/system-design/notification-system";
import { lesson as pubSub } from "@/content/system-design/pub-sub";
import { lesson as quorums } from "@/content/system-design/quorums";
import { lesson as replication } from "@/content/system-design/replication";
import { lesson as retriesAndCircuitBreakers } from "@/content/system-design/retries-and-circuit-breakers";
import { lesson as searchAutocomplete } from "@/content/system-design/search-autocomplete";
import { lesson as sharding } from "@/content/system-design/sharding";
import { lesson as sqlVsNosql } from "@/content/system-design/sql-vs-nosql";
import { lesson as statelessServices } from "@/content/system-design/stateless-services";
import { lesson as urlShortener } from "@/content/system-design/url-shortener";
import { lesson as webCrawler } from "@/content/system-design/web-crawler";
import { lesson as writeAheadLog } from "@/content/system-design/write-ahead-log";
import { lessonPath, subjects, type Lesson, type LessonLink, type Subject } from "./lesson";
import type { Entity, Scene } from "./scene";

/** Every published lesson, in teaching order. */
export const lessons: Lesson[] = [
  bigO,
  arrays,
  binarySearch,
  twoPointers,
  slidingWindow,
  prefixSums,
  linkedList,
  stack,
  queue,
  hashTable,
  recursion,
  insertionSort,
  mergeSort,
  quickSort,
  binaryTreeTraversal,
  binarySearchTree,
  trie,
  heap,
  heapSort,
  graphBasics,
  breadthFirstSearch,
  depthFirstSearch,
  topologicalSort,
  dijkstra,
  unionFind,
  minimumSpanningTree,
  howARequestTravels,
  latencyAndThroughput,
  capacityEstimates,
  loadBalancing,
  statelessServices,
  caching,
  cdn,
  apiGateway,
  apiStyles,
  sqlVsNosql,
  indexes,
  replication,
  sharding,
  consistentHashing,
  capTheorem,
  consensusAndLeaderElection,
  quorums,
  bloomFilters,
  writeAheadLog,
  messageQueues,
  pubSub,
  deadLetterQueues,
  failoverAndHighAvailability,
  retriesAndCircuitBreakers,
  idempotency,
  backpressure,
  distributedLocks,
  distributedTracing,
  urlShortener,
  newsFeed,
  chatSystem,
  notificationSystem,
  webCrawler,
  searchAutocomplete,
  dns,
  tcp,
  udp,
  http,
  tls,
  dhcp,
  closedLoop,
  ohmsLaw,
  seriesAndParallel,
  ledAndResistor,
  voltageDivider,
  capacitorCharging,
  transistorSwitch,
  passwordHashing,
  twoFactorCodes,
  sessions,
  publicKeyEncryption,
  digitalSignatures,
  manInTheMiddle,
  phishingAndPasskeys,
  sqlInjection,
  crossSiteScripting,
  crossSiteRequestForgery,
  accessControl,
  supplyChainAttacks,
  rateLimiting,
  firewalls,
  tokens,
  howAnLlmWrites,
  samplingTopKTopP,
  neuralNetworks,
  howAModelLearns,
  attention,
  kvCache,
  trainingAnLlm,
  rlhfAndDpo,
  quantization,
  mixtureOfExperts,
  speculativeDecoding,
  reasoningModels,
  contextWindow,
  multimodalModels,
  diffusionModels,
  embeddings,
  vectorSearch,
  chunkingForRag,
  hybridSearchAndReranking,
  retrievalAugmentedGeneration,
  semanticCaching,
  fineTuning,
  loraFineTuning,
  writingPrompts,
  structuredOutput,
  modelRouting,
  aiAgents,
  modelContextProtocol,
  langchain,
  langgraph,
  severalAgents,
  agentMemory,
  humanInTheLoop,
  guardrailsAndPii,
  hallucinationsAndGrounding,
  testingAiAnswers,
  llmAsAJudge,
  promptInjection,
  regionsAndZones,
  iam,
  vpc,
  s3,
  autoScaling,
  ecs,
  lambda,
];

export const findLesson = (subject: string, slug: string) =>
  lessons.find((lesson) => lesson.subject === subject && lesson.slug === slug);

export const lessonLinks: LessonLink[] = lessons.map((lesson) => ({
  path: lessonPath(lesson),
  title: lesson.title,
  subject: lesson.subject,
  keywords: lesson.keywords,
  steps: lesson.steps.length,
}));

/** Subjects with at least one lesson, in order. */
export const openSubjects = (Object.keys(subjects) as Subject[]).filter((subject) =>
  lessons.some((lesson) => lesson.subject === subject),
);

/** The picture that stands for a lesson: the first one where something is being looked at. */
export function coverScene(lesson: Lesson): Scene {
  const isActive = (entity: Entity) => (entity.kind === "block" && entity.tone === "active") || (entity.kind === "wire" && Boolean(entity.flow));
  return (lesson.steps.find((step) => step.scene.entities.some(isActive)) ?? lesson.steps[0]).scene;
}
