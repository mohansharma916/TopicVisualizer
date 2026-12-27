import { lesson as agentMemory } from "@/content/ai/agent-memory";
import { lesson as aiAgents } from "@/content/ai/ai-agents";
import { lesson as attention } from "@/content/ai/attention";
import { lesson as contextWindow } from "@/content/ai/context-window";
import { lesson as embeddings } from "@/content/ai/embeddings";
import { lesson as fineTuning } from "@/content/ai/fine-tuning";
import { lesson as howAModelLearns } from "@/content/ai/how-a-model-learns";
import { lesson as howAnLlmWrites } from "@/content/ai/how-an-llm-writes";
import { lesson as langchain } from "@/content/ai/langchain";
import { lesson as langgraph } from "@/content/ai/langgraph";
import { lesson as modelContextProtocol } from "@/content/ai/model-context-protocol";
import { lesson as neuralNetworks } from "@/content/ai/neural-networks";
import { lesson as promptInjection } from "@/content/ai/prompt-injection";
import { lesson as retrievalAugmentedGeneration } from "@/content/ai/retrieval-augmented-generation";
import { lesson as severalAgents } from "@/content/ai/several-agents";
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
import { lesson as capacitorCharging } from "@/content/electronics/capacitor-charging";
import { lesson as closedLoop } from "@/content/electronics/closed-loop";
import { lesson as ledAndResistor } from "@/content/electronics/led-and-resistor";
import { lesson as ohmsLaw } from "@/content/electronics/ohms-law";
import { lesson as seriesAndParallel } from "@/content/electronics/series-and-parallel";
import { lesson as transistorSwitch } from "@/content/electronics/transistor-switch";
import { lesson as voltageDivider } from "@/content/electronics/voltage-divider";
import { lesson as dhcp } from "@/content/protocols/dhcp";
import { lesson as dns } from "@/content/protocols/dns";
import { lesson as http } from "@/content/protocols/http";
import { lesson as tcp } from "@/content/protocols/tcp";
import { lesson as tls } from "@/content/protocols/tls";
import { lesson as udp } from "@/content/protocols/udp";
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
import { lesson as caching } from "@/content/system-design/caching";
import { lesson as howARequestTravels } from "@/content/system-design/how-a-request-travels";
import { lesson as loadBalancing } from "@/content/system-design/load-balancing";
import { lesson as messageQueues } from "@/content/system-design/message-queues";
import { lesson as replication } from "@/content/system-design/replication";
import { lesson as sharding } from "@/content/system-design/sharding";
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
  loadBalancing,
  caching,
  replication,
  sharding,
  messageQueues,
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
  neuralNetworks,
  howAModelLearns,
  attention,
  trainingAnLlm,
  contextWindow,
  embeddings,
  vectorSearch,
  retrievalAugmentedGeneration,
  fineTuning,
  writingPrompts,
  structuredOutput,
  aiAgents,
  modelContextProtocol,
  langchain,
  langgraph,
  severalAgents,
  agentMemory,
  testingAiAnswers,
  promptInjection,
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
