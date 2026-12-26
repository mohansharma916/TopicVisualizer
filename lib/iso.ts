export const UNIT = 44;

const COS = Math.cos(Math.PI / 6);
const SIN = 0.5;

/** Grid position to screen pixels. x runs down-right, y runs down-left, z is up. */
export function project(x: number, y: number, z = 0) {
  return { x: (x - y) * COS * UNIT, y: ((x + y) * SIN - z) * UNIT };
}

/** SVG transform that lays flat artwork, drawn in pixels, onto the floor plane. */
export const floorPlane = [COS, SIN, -COS, SIN];
