import { arc, isoPoints, round, type Corner3 } from "./iso";
import type { ElectronicPart, Facing, Pose } from "./scene";

type Attributes = Record<string, string>;
/** A drawing: the left side, right side and top, then more layers in order. `data-paint` names the colour of each in stage.module.css. */
type Drawing = { sides: Attributes[]; layers: Attributes[] };

const path = (...shapes: Corner3[][]) => shapes.map((corners) => `M${isoPoints(...corners).replaceAll(" ", "L")}Z`).join("");
const layer = (paint: string, ...shapes: Corner3[][]): Attributes => ({ "data-paint": paint, d: path(...shapes) });
const radians = (degrees: number) => (degrees * Math.PI) / 180;

const digits = ["#1d1d22", "#7a4420", "#d0301c", "#f27d16", "#f7cf1d", "#2f9443", "#2a5fd0", "#8443b8", "#8a8f98", "#fbfbfb"];
const gold = "#b98a17";
const silver = "#c3c8d0";

/** The colour code printed on a resistor: two or three digits, how many zeros follow, and gold for "within 5%". */
export function resistorBands(ohms: number): string[] {
  const [mantissa, exponent] = ohms.toExponential(2).split("e").map(Number);
  const number = String(Math.round(mantissa * 100));
  const shown = number.endsWith("0") ? number.slice(0, 2) : number;
  const zeros = exponent - (shown.length - 1);
  return [...[...shown].map((digit) => digits[Number(digit)]), zeros === -1 ? gold : zeros === -2 ? silver : digits[zeros], gold];
}

/** Draws an electronic part inside the space it takes up. `facing` is the way current goes through it. */
export function drawPart(piece: ElectronicPart, p: Pose, facing: Facing = "x", ohms = 100): Drawing {
  const [right, front, top] = [p.x + p.w, p.y + p.d, p.z + p.h];
  const [cx, cy, cz] = [p.x + p.w / 2, p.y + p.d / 2, p.z + p.h / 2];
  const isAlongX = facing.endsWith("x");
  const isReversed = facing.startsWith("-");
  const on = String(round(1 - p.off));

  // Places on the box: the left side and right side go from 0 to 1 across and up, and the lid along and across the wire.
  const box = (at: (u: number, v: number) => Corner3) => (u: number, v: number, w: number, h: number) => [at(u, v), at(u + w, v), at(u + w, v + h), at(u, v + h)];
  const onLeft = box((u, v) => [p.x + u * p.w, front, p.z + v * p.h]);
  const onRight = box((u, v) => [right, front - u * p.d, p.z + v * p.h]);
  const lidAt = (along: number, side: number, up = 0): Corner3 => {
    const share = isReversed ? 1 - along : along;
    return isAlongX ? [p.x + share * p.w, p.y + side * p.d, top + up] : [p.x + side * p.w, p.y + share * p.d, top + up];
  };
  const onLid = box(lidAt);
  /** Both visible sides of a slice across the wire, from 0 where current comes in to 1 where it goes out. */
  const slice = (from: number, to: number) => {
    const [a, b] = isReversed ? [1 - to, 1 - from] : [from, to];
    return isAlongX ? onLeft(a, 0, b - a, 1) : onRight(1 - b, 0, b - a, 1);
  };
  const boxSides = [onLeft(0, 0, 1, 1), onRight(0, 0, 1, 1), box((u, v) => [p.x + u * p.w, p.y + v * p.d, top])(0, 0, 1, 1)].map((corners) => ({ points: isoPoints(...corners) }));

  // An upright round shape around the middle, and the part of it that faces us, from 135 degrees over 45 to -45.
  const ring = (radius: number, z: number, from = 0, to = 360) => arc({ x: cx - radius, y: cy - radius, w: 2 * radius, d: 2 * radius }, z, from, to);
  const wall = (radius: number, low: number, high: number, from: number, to: number) => [...ring(radius, low, from, to), ...ring(radius, high, to, from)];
  /** The outline of a ball as we see it, by angle on the screen. `flat` presses it together while it grows. */
  const ball = (radius: number, z: number, flat: number, from = 0, to = 360) =>
    Array.from({ length: 25 }, (_, i): Corner3 => {
      const angle = radians(from + ((to - from) * i) / 24);
      const [across, up] = [(Math.cos(angle) * radius) / Math.SQRT2, (Math.sin(angle) * radius) / Math.sqrt(6)];
      return [cx + across - up, cy - across - up, z + 2 * up * flat];
    });
  const rays = (z: number, near: number, far: number) =>
    [0, 36, 72, 108, 144, 180].map((degrees) => {
      const at = (turn: number, long: number) => ball(long, z, 1, degrees + turn, degrees + turn)[0];
      return [at(-3, near), at(3, near), at(2, far), at(-2, far)];
    });
  const glow = (z: number): Attributes => ({ "data-paint": "glow", transform: `translate(${isoPoints([cx, cy, z]).replace(",", " ")})`, opacity: on });

  switch (piece) {
    case "battery": {
      const [plus, minus] = [0.89, 0.09];
      const sign = (along: number) => onLid(along - 0.035, 0.36, 0.07, 0.28);
      // In two halves, because overlapping shapes cut holes into each other.
      const crossbar = [plus - 0.06, plus + 0.035].map((along) => onLid(along, 0.45, 0.025, 0.1));
      // The end that faces us has a contact for the wire.
      const contact = isAlongX ? onRight(0.32, 0.25, 0.36, 0.5) : onLeft(0.32, 0.25, 0.36, 0.5);
      return {
        sides: boxSides,
        layers: [layer("copper", onLid(0.78, 0, 0.22, 1)), layer("copper-side", slice(0.78, 1)), layer("dark", sign(plus), ...crossbar), layer("light", sign(minus)), layer("metal", contact)],
      };
    }
    case "resistor": {
      // It lies along the wire: a thin body between two thicker ends. 0 is the far end, 1 the near one.
      const around = (u: number, share: number, from: number, to: number) =>
        Array.from({ length: 13 }, (_, i): Corner3 => {
          const angle = radians(from + ((to - from) * i) / 12);
          const [out, z] = [(Math.cos(angle) * share) / 2, cz + (Math.sin(angle) * share * p.h) / 2];
          return isAlongX ? [p.x + u * p.w, cy + out * p.d, z] : [cx + out * p.w, p.y + u * p.d, z];
        });
      const skin = (start: number, end: number, share: number, from: number, to: number) => [...around(start, share, from, to), ...around(end, share, to, from)];
      const tube = (start: number, end: number, share: number) => {
        const [low, cap] = [skin(start, end, share, -45, 35), around(end, share, 0, 360)];
        return [isAlongX ? low : cap, isAlongX ? cap : low, skin(start, end, share, 35, 135)];
      };
      const painted = (shapes: Corner3[][]) => shapes.map((shape, i) => layer(["left", "right", "top"][i], shape));
      const bands = resistorBands(ohms);
      const places = bands.length === 4 ? [0.26, 0.38, 0.5, 0.7] : [0.24, 0.34, 0.44, 0.54, 0.72];
      return {
        sides: tube(0, 0.2, 1).map((corners) => ({ points: isoPoints(...corners) })),
        layers: [
          ...painted(tube(0.2, 0.82, 0.78)),
          ...bands.map((fill, i) => ({ ...layer("band", skin(places[i], places[i] + 0.065, 0.78, -45, 135)), fill })),
          ...painted(tube(0.82, 1, 1)),
          layer("shine", skin(0.21, 0.8, 0.78, 92, 108), skin(0.84, 0.98, 1, 92, 108), skin(0.02, 0.18, 1, 92, 108)),
        ],
      };
    }
    case "led": {
      // A round lens on a wide foot. The light comes from a tiny crystal inside.
      const [radius, neck, foot] = [p.w * 0.42, p.z + 0.55 * p.h, p.z + 0.14 * p.h];
      const flat = (0.45 * p.h) / radius;
      const post = (at: number, high: number) => [ball(at - 0.05, p.z, 1, 0, 0)[0], ball(at + 0.05, p.z, 1, 0, 0)[0]].flatMap(([x, y]): Corner3[] => [[x, y, foot], [x, y, high]]);
      const upright = ([a, b, c, d]: Corner3[]) => [a, b, d, c];
      return {
        sides: [wall(radius, p.z, neck, 135, 20), wall(radius, p.z, neck, 20, -45), [...ball(radius, neck, flat, 0, 180), ...ring(radius, neck, 135, -45)]].map((corners) => ({ points: isoPoints(...corners) })),
        layers: [
          layer("inside", upright(post(-0.12, neck + 0.05)), upright(post(0.12, neck - 0.05))),
          layer("right", wall(p.w / 2, p.z, foot, 135, -45)),
          layer("top", [...ring(p.w / 2, foot, 135, -45), ...ring(radius, foot, -45, 135)]),
          { ...layer("lit", [...ball(radius * 0.68, neck, flat, 0, 180), ...ring(radius * 0.68, neck, 135, -45)], ...rays(neck + 0.1, 0.85, 1.2)), opacity: on },
          layer("shine", [...ball(radius * 0.84, neck, flat, 105, 160), ...ball(radius * 0.66, neck, flat, 160, 105)]),
          glow(neck),
        ],
      };
    }
    case "lamp": {
      // A glass bulb on a screw base, with a wire between two posts.
      const [radius, base] = [p.w * 0.46, p.z + 0.3 * p.h];
      const flat = (0.7 * p.h) / (2.1 * radius);
      const middle = base + radius * flat;
      const inBulb = (across: number, up: number): Corner3 => {
        const [x, y] = ball(across, middle, 1, 0, 0)[0];
        return [x, y, middle + up * flat];
      };
      const bar = (from: [number, number], to: [number, number]) => [inBulb(from[0] - 0.02, from[1]), inBulb(from[0] + 0.02, from[1] + 0.02), inBulb(to[0] + 0.02, to[1] + 0.02), inBulb(to[0] - 0.02, to[1])];
      const spots: [number, number][] = [[-0.2, 0.06], [-0.1, 0.15], [0, 0.04], [0.1, 0.15], [0.2, 0.06]];
      const filament = spots.slice(1).map((spot, i) => bar(spots[i], spot));
      return {
        sides: [wall(radius * 0.5, p.z, base + 0.1 * p.h, 135, 20), wall(radius * 0.5, p.z, base + 0.1 * p.h, 20, -45), ball(radius, middle, flat)].map((corners) => ({ points: isoPoints(...corners) })),
        layers: [
          layer("dark", ...[0.06, 0.15, 0.24].map((up) => wall(radius * 0.5, p.z + up * p.h, p.z + (up + 0.035) * p.h, 135, -45))),
          { ...layer("lit", ball(radius * 0.92, middle, flat)), opacity: String(round(0.75 * (1 - p.off))) },
          layer("inside", bar([-0.1, -0.42], [-0.2, 0.06]), bar([0.1, -0.42], [0.2, 0.06])),
          layer("inside", ...filament),
          { ...layer("hot", ...filament, ...rays(middle, 0.68, 0.98)), opacity: on },
          layer("shine", [...ball(radius * 0.86, middle, flat, 105, 170), ...ball(radius * 0.7, middle, flat, 170, 105)]),
          glow(middle),
        ],
      };
    }
    case "switch": {
      // The lever lies on both contacts when closed, and its end is up in the air when open.
      const up = 0.08 + p.off * 0.45;
      const lever = (from: number, to: number, narrow = 0) => [0.38 + narrow, 0.62 - narrow].flatMap((side, i) => (i ? [to, from] : [from, to]).map((along) => lidAt(along, side, 0.08 + ((up - 0.08) * (along - 0.12)) / 0.76)));
      return { sides: boxSides, layers: [layer("metal", onLid(0.06, 0.26, 0.17, 0.48), onLid(0.76, 0.26, 0.17, 0.48)), layer("copper", lever(0.12, 0.74)), layer("handle", lever(0.7, 1, -0.05))] };
    }
    case "capacitor": {
      // A metal can in a sleeve. The stripe marks its minus side, and the window shows how full it is.
      const radius = p.w / 2;
      const at = (share: number) => p.z + share * p.h;
      const score = (turn: number) => [turn - 6, turn + 6, turn + 174, turn + 186].map((degrees) => ring(radius * 0.62, top, degrees, degrees)[0]);
      return {
        sides: [wall(radius, p.z, top, 135, 20), wall(radius, p.z, top, 20, -45), ring(radius, top)].map((corners) => ({ points: isoPoints(...corners) })),
        layers: [
          layer("light", wall(radius, at(0), at(1), 8, -20)),
          layer("dark", ...[0.2, 0.45, 0.7].map((up) => wall(radius, at(up), at(up + 0.07), 2, -14))),
          layer("dark", wall(radius, at(0.12), at(0.88), 78, 32)),
          layer("lit", wall(radius, at(0.12), at(0.12 + 0.76 * (1 - p.off)), 78, 32)),
          layer("metal", ring(radius * 0.8, top)),
          layer("dark", score(0), score(90)),
        ],
      };
    }
    case "transistor": {
      // Black plastic with metal legs. The strip on top lights up as far as it lets current through.
      const leg = isAlongX ? onRight(0.38, 0, 0.24, 0.4) : onLeft(0.38, 0, 0.24, 0.4);
      const foot = isAlongX ? [0.38, 0.62].flatMap((side, i): Corner3[] => (i ? [0.28, 0] : [0, 0.28]).map((out) => [right + out, front - side * p.d, p.z])) : [0.38, 0.62].flatMap((side, i): Corner3[] => (i ? [0.28, 0] : [0, 0.28]).map((out) => [p.x + side * p.w, front + out, p.z]));
      return { sides: boxSides, layers: [layer("metal", leg, foot), layer("dark", onLid(0.1, 0.34, 0.8, 0.32)), { ...layer("lit", onLid(0.1, 0.34, 0.8, 0.32)), opacity: on }] };
    }
    case "chip": {
      // A small computer with a row of legs. The light shows that its pin is switched on.
      const spots = [0.1, 0.32, 0.54, 0.76];
      const legs = spots.map((u) => (isAlongX ? onLeft(u, 0, 0.12, 0.6) : onRight(u, 0, 0.12, 0.6)));
      const light = onLid(0.68, 0.36, 0.18, 0.28);
      return { sides: boxSides, layers: [layer("metal", ...legs), layer("dark", light, onLid(0, 0.38, 0.1, 0.24)), { ...layer("lit", light), opacity: on }] };
    }
  }
}
