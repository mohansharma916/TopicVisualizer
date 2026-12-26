import { notFound } from "next/navigation";
import { ImageResponse } from "next/og";
import { subjects } from "@/lib/lesson";
import { findLesson, lessons } from "@/lib/lessons";
import { drawOrder, frameScene, restPoses, shapes, viewBox, type Entity, type Scene, type Tone } from "@/lib/scene";

export const alt = "A lesson scene drawn with isometric blocks";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export function generateStaticParams() {
  return lessons.map(({ subject, slug }) => ({ subject, lesson: slug }));
}

// Light theme colours from stage.module.css: left, right, top.
const tones: Record<Tone, string[]> = {
  base: ["#eba91f", "#cc8210", "#ffd04a"],
  active: ["#e4593a", "#bd3d22", "#ff8f70"],
  done: ["#28a56b", "#17804f", "#63d69a"],
  muted: ["#86a9c2", "#7599b3", "#a5c4da"],
};

/** The scene without its text, which the image renderer cannot draw inside an SVG. */
function toSvg(scene: Scene) {
  const poses = restPoses(scene);
  const polygons = (entity: Entity, fills: string[]) => {
    const parts = shapes(entity, poses.get(entity.id)!, poses);
    return fills.map((fill, i) => `<polygon fill="${fill}" points="${parts[i].points}"/>`).join("");
  };
  const of = (kind: Entity["kind"]) => scene.entities.filter((e) => e.kind === kind);
  const byId = new Map(scene.entities.map((e) => [e.id, e]));
  const blocks = drawOrder(of("block").map((e) => e.id), poses).map((id) => byId.get(id)!);
  const body = [
    ...of("platform").map((e) => polygons(e, ["#e6f3fc"])),
    ...of("arrow").map((e) => polygons(e, ["#12304b"])),
    ...blocks.map((e) => polygons(e, tones[(e.kind === "block" && e.tone) || "base"])),
  ].join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox(frameScene(scene))}">${body}</svg>`;
}

export default async function Image({ params }: { params: Promise<{ subject: string; lesson: string }> }) {
  const { subject, lesson: slug } = await params;
  const lesson = findLesson(subject, slug) ?? notFound();
  const isActive = (entity: Entity) => entity.kind === "block" && entity.tone === "active";
  const { scene } = lesson.steps.find((step) => step.scene.entities.some(isActive)) ?? lesson.steps[0];
  const { w, h } = frameScene(scene);
  const width = 660;

  return new ImageResponse(
    (
      <div style={{ display: "flex", alignItems: "center", width: "100%", height: "100%", padding: 60, background: "#c4dff2", color: "#12304b" }}>
        <div style={{ display: "flex", flexDirection: "column", width: 420 }}>
          <div style={{ fontSize: 84, lineHeight: 1.05 }}>{lesson.title}</div>
          <div style={{ fontSize: 34, marginTop: 28 }}>{`${subjects[lesson.subject]}, step by step`}</div>
          <div style={{ fontSize: 28, marginTop: 110 }}>TopicVisualizer</div>
        </div>
        {/* eslint-disable-next-line jsx-a11y/alt-text */}
        <img width={width} height={(width * h) / w} src={`data:image/svg+xml;base64,${Buffer.from(toSvg(scene)).toString("base64")}`} />
      </div>
    ),
    size,
  );
}
