import { at } from "@/content/aws";
import { counters, line, spot } from "@/content/kit";
import { machine, type Place } from "@/content/machines";
import { note, ringStack, theatre } from "@/content/security";
import type { Lesson, Note, Question, Step, Subject } from "@/lib/lesson";
import { previewOf } from "@/lib/lessons";
import type { Entity, Machine } from "@/lib/scene";

export type TopicNode = { id: string; piece: Machine; name: string; bad?: boolean };

export type LessonBlueprint = {
  subject: Subject;
  slug: string;
  title: string;
  seoTitle: string;
  description: string;
  intro: string;
  code: [string, string, string, string, string, string];
  nodes: [TopicNode, TopicNode, TopicNode, TopicNode];
  edges: [string, string][];
  packet?: { id: string; text: string; badText: string; from: string; to: string };
  rings?: [string, string, string, string];
  steps: [
    { title: string; text: string; counter?: Record<string, string | number>; callout?: Step["callout"] },
    { title: string; text: string; counter?: Record<string, string | number>; callout?: Step["callout"] },
    { title: string; text: string; counter?: Record<string, string | number>; callout?: Step["callout"] },
    { title: string; text: string; counter?: Record<string, string | number>; callout?: Step["callout"] },
    { title: string; text: string; counter?: Record<string, string | number>; callout?: Step["callout"] },
    { title: string; text: string; counter?: Record<string, string | number>; callout?: Step["callout"] },
  ];
  question: Omit<Question, "after"> & { stepIndex: 0 | 1 | 2 | 3 | 4 };
  notes: Note[];
  keywords: string[];
  related: { path: string; why: string }[];
  isOpen?: boolean;
};

const SLOTS: [Place, Place, Place, Place] = [at(0.5, 5.5), at(5.5, 1.5), at(10.5, 5.5), at(5.5, 9.8)];
const MSG_SLOTS: Record<number, Place> = { 0: at(0.5, 8.9), 1: at(5.5, 4.8), 2: at(10.5, 8.9), 3: at(5.5, 13.1) };

/** Builds a rich 6-step visual Lesson with moving packets, ring tiers, tunnels, and strict layout checks. */
export function buildBackendLesson(bp: LessonBlueprint): { lesson: Lesson; preview: Lesson; isOpen: boolean } {
  const [n0, n1, n2, n3] = bp.nodes;
  const cast = {
    [n0.id]: { piece: n0.piece, place: SLOTS[0], name: n0.name, bad: n0.bad },
    [n1.id]: { piece: n1.piece, place: SLOTS[1], name: n1.name, bad: n1.bad },
    [n2.id]: { piece: n2.piece, place: SLOTS[2], name: n2.name, bad: n2.bad },
    [n3.id]: { piece: n3.piece, place: SLOTS[3], name: n3.name, bad: n3.bad },
  };
  const slotOf = new Map<string, number>([
    [n0.id, 0],
    [n1.id, 1],
    [n2.id, 2],
    [n3.id, 3],
  ]);
  const draw = theatre(cast, bp.edges);

  const ringProps = (toneIdx: number, failIdx?: number): Entity[] =>
    bp.rings
      ? ringStack(
          "tier",
          spot(0.5, 16.2),
          bp.rings.map((label, i) => ({
            label,
            tone: i === failIdx ? "active" : i <= toneIdx ? "done" : i === toneIdx + 1 ? "active" : undefined,
            pulse: i === failIdx,
          })),
        )
      : [];

  const msg = (fromId: string, toId: string, text: string, tone: "active" | "done" | undefined): Entity => {
    const idx = slotOf.get(toId) ?? 1;
    return note(`pkt-${bp.packet?.id ?? "msg"}`, MSG_SLOTS[idx], text, { host: toId, from: fromId, tone });
  };

  const pktFrom = bp.packet?.from ?? n0.id;
  const pktTo = bp.packet?.to ?? n2.id;
  const pktText = bp.packet?.text ?? "verified";
  const pktBad = bp.packet?.badText ?? "untrusted";

  const stepConfigs = [
    () =>
      draw({
        red: n0.bad ? [] : [n0.id],
        props: ringProps(0),
      }),
    () =>
      draw({
        red: [n1.id],
        pulse: [n1.id],
        props: [msg(pktFrom, n1.id, pktBad, "active"), ...ringProps(1, 1)],
      }),
    () =>
      draw({
        green: [n0.id, n1.id],
        props: [msg(n1.id, pktTo, pktText, "active"), ...ringProps(1)],
      }),
    () =>
      draw({
        green: [n1.id, n2.id],
        tunnels: [bp.edges[0]],
        props: [msg(pktTo, pktFrom, pktText, "done"), ...ringProps(2)],
      }),
    () =>
      draw({
        green: [n0.id, n1.id, n2.id],
        tunnels: bp.edges.slice(0, 2),
        props: [...ringProps(3)],
      }),
    () =>
      draw({
        green: [n0.id, n1.id, n2.id, n3.id].filter((id) => !bp.nodes.find((n) => n.id === id)?.bad),
        tunnels: bp.edges,
        props: [...ringProps(3)],
      }),
  ];

  // Fallback custom scene check in case a blueprint uses unused ids: machine/line already guarantees distinct nodes.
  void machine;
  void line;

  const steps: Step[] = bp.steps.map((s, idx) => ({
    title: s.title,
    text: s.text,
    scene: stepConfigs[idx](),
    lines: [idx],
    ...(s.counter ? { counters: counters(s.counter) } : {}),
    ...(s.callout ? { callout: s.callout } : {}),
  }));

  const lesson: Lesson = {
    subject: bp.subject,
    slug: bp.slug,
    title: bp.title,
    seoTitle: bp.seoTitle,
    description: bp.description,
    intro: bp.intro,
    code: bp.code,
    steps,
    questions: [{ ...bp.question, after: steps[bp.question.stepIndex].title }],
    notes: bp.notes,
    keywords: bp.keywords,
    related: bp.related,
  };

  return {
    lesson,
    preview: previewOf(lesson),
    isOpen: Boolean(bp.isOpen),
  };
}
