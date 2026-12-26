export const UNIT = 44;

const COS = Math.cos(Math.PI / 6);
const SIN = 0.5;

/** Grid position to screen pixels. x runs down-right, y runs down-left, z is up. */
export function project(x: number, y: number, z = 0) {
  return { x: (x - y) * COS * UNIT, y: ((x + y) * SIN - z) * UNIT };
}

/** SVG transform that lays flat artwork, drawn in pixels, onto the floor plane. */
export const floorPlane = [COS, SIN, -COS, SIN];

export type Corner3 = [x: number, y: number, z: number];

export const round = (n: number) => Math.round(n * 100) / 100;

/** Corners in the grid as the points of an SVG polygon. */
export const isoPoints = (...corners: Corner3[]) =>
  corners
    .map((corner) => {
      const { x, y } = project(...corner);
      return `${round(x)},${round(y)}`;
    })
    .join(" ");

const ARC = 14; // straight pieces per arc

/** Corners of an arc around a round shape that fills a rectangle on the floor, by angle in degrees. */
export function arc({ x, y, w, d }: { x: number; y: number; w: number; d: number }, z: number, from: number, to: number) {
  return Array.from({ length: ARC + 1 }, (_, i): Corner3 => {
    const angle = ((from + ((to - from) * i) / ARC) * Math.PI) / 180;
    return [x + (w / 2) * (1 + Math.cos(angle)), y + (d / 2) * (1 + Math.sin(angle)), z];
  });
}
