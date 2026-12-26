import { ImageResponse } from "next/og";
import { drawOrder, frameScene, restPoses, shapes, viewBox, type Entity, type Scene, type Tone } from "./scene";
import { siteName } from "./site";

export const shareSize = { width: 1200, height: 630 };

// Light theme colours from stage.module.css: left, right, top.
const tones: Record<Tone, string[]> = {
  base: ["#eba91f", "#cc8210", "#ffd04a"],
  active: ["#e4593a", "#bd3d22", "#ff8f70"],
  done: ["#28a56b", "#17804f", "#63d69a"],
  muted: ["#86a9c2", "#7599b3", "#a5c4da"],
};
const machine = ["#5877dc", "#3f5bb8", "#86a5ff"];

const plastic = ["#414b67", "#30384f", "#56617f"];
const parts: Partial<Record<string, string[]>> = {
  battery: plastic,
  switch: plastic,
  transistor: plastic,
  chip: plastic,
  led: ["#e8553a", "#c43c22", "#ff8468"],
  lamp: ["#aab4c6", "#8590a6", "#f6fbff"],
  resistor: ["#dcc08a", "#bd9d63", "#f5e2b8"],
  capacitor: ["#3a5cc0", "#2c4798", "#5b7fe0"],
};
const paints: Record<string, string> = {
  lit: "#ffe58a",
  hot: "#ff9d1c",
  light: "#e4ebf7",
  metal: "#ccd4e0",
  copper: "#f0a35e",
  "copper-side": "#bf6f33",
  handle: "#e4593a",
};
/** Colours that let what is below shine through. */
const clear: Record<string, [string, number]> = { dark: ["#13204f", 0.55], inside: ["#3a2430", 0.6], shine: ["#fff", 0.55] };

const fillsOf = (entity: Entity) => {
  if (entity.kind !== "block") return tones.base;
  return entity.piece && (entity.tone ?? "base") === "base" ? (parts[entity.piece] ?? machine) : tones[entity.tone ?? "base"];
};

/** The scene without its text, which the image renderer cannot draw inside an SVG. */
function toSvg(scene: Scene) {
  const poses = restPoses(scene);
  const polygons = (entity: Entity, fills: string[]) => {
    const parts = shapes(entity, poses.get(entity.id)!, poses);
    const layers = parts.slice(4).filter((layer) => layer.d);
    const faces = ["left", "right", "top"];
    return (
      fills.map((fill, i) => `<polygon fill="${fill}" points="${parts[i].points}"/>`).join("") +
      layers
        .map(({ "data-paint": paint, d, fill, opacity = 1 }) => {
          const [colour, strength] = clear[paint] ?? [fill ?? paints[paint] ?? fills[faces.indexOf(paint)], 1];
          return `<path fill-rule="evenodd" fill="${colour}" fill-opacity="${strength}" opacity="${opacity}" d="${d}"/>`;
        })
        .join("")
    );
  };
  const of = (kind: Entity["kind"]) => scene.entities.filter((e) => e.kind === kind);
  const byId = new Map(scene.entities.map((e) => [e.id, e]));
  const blocks = drawOrder(of("block").map((e) => e.id), poses).map((id) => byId.get(id)!);
  const body = [
    ...of("platform").map((e) => polygons(e, ["#e6f3fc"])),
    ...of("wire").map((e) => `<polyline fill="none" stroke="#7599b3" stroke-width="7" points="${shapes(e, poses.get(e.id)!, poses)[0].points}"/>`),
    ...of("arrow").map((e) => polygons(e, ["#12304b"])),
    ...blocks.map((e) => polygons(e, fillsOf(e))),
  ].join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox(frameScene(scene))}">${body}</svg>`;
}

/** The picture shown when a page is shared: its title beside one of its scenes. */
export function shareImage(title: string, subtitle: string, scene: Scene) {
  const { w, h } = frameScene(scene);
  const width = 660;

  return new ImageResponse(
    (
      <div style={{ display: "flex", alignItems: "center", width: "100%", height: "100%", padding: 60, background: "#c4dff2", color: "#12304b" }}>
        <div style={{ display: "flex", flexDirection: "column", width: 420 }}>
          <div style={{ fontSize: 84, lineHeight: 1.05 }}>{title}</div>
          <div style={{ fontSize: 34, marginTop: 28 }}>{subtitle}</div>
          <div style={{ fontSize: 28, marginTop: 110 }}>{siteName}</div>
        </div>
        {/* eslint-disable-next-line jsx-a11y/alt-text, @next/next/no-img-element */}
        <img width={width} height={(width * h) / w} src={`data:image/svg+xml;base64,${Buffer.from(toSvg(scene)).toString("base64")}`} />
      </div>
    ),
    shareSize,
  );
}
