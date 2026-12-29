/** How many days in a row somebody has learned, up to today. A day that is not over yet does not break it. Days are written as 2026-12-31. */
export function daysInARow(days: string[], today: string) {
  const had = new Set(days);
  const day = new Date(`${today}T00:00:00Z`);
  const name = () => day.toISOString().slice(0, 10);
  if (!had.has(name())) day.setUTCDate(day.getUTCDate() - 1);
  let count = 0;
  for (; had.has(name()); day.setUTCDate(day.getUTCDate() - 1)) count++;
  return count;
}
