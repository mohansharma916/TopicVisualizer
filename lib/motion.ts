type Curve = [number, number, number, number];

const soft: Curve = [0.2, 0.7, 0.2, 1];
const overshoot: Curve = [0.34, 1.56, 0.64, 1];
const accelerate: Curve = [0.4, 0, 1, 1];
const smooth: Curve = [0.65, 0, 0.35, 1];

// Seconds, the unit the Motion library uses. Every duration in the app comes from here.
export const motionTokens = {
  press: { duration: 0.12, ease: soft },
  ui: { duration: 0.22, ease: soft },
  enter: { duration: 0.38, ease: overshoot },
  exit: { duration: 0.22, ease: accelerate },
  move: { duration: 0.52, ease: smooth },
  travel: { duration: { min: 0.6, max: 1.2 }, ease: smooth },
  camera: { duration: 0.7, ease: smooth },
};

const css = ({ duration, ease }: { duration: number; ease: Curve }) =>
  `${duration}s cubic-bezier(${ease.join(", ")})`;

export const motionCssVars = {
  "--motion-press": css(motionTokens.press),
  "--motion-ui": css(motionTokens.ui),
};
