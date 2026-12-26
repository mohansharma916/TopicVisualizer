/** Calls `onTime` with the seconds passed, once a frame, and `onEnd` when the time is up. Returns a function that stops it. */
export function runClock(seconds: number, onTime: (time: number) => void, onEnd: () => void) {
  let start: number | undefined;
  let frame = requestAnimationFrame(function tick(now) {
    start ??= now;
    const time = (now - start) / 1000;
    if (time >= seconds) return onEnd();
    onTime(time);
    frame = requestAnimationFrame(tick);
  });
  return () => cancelAnimationFrame(frame);
}
