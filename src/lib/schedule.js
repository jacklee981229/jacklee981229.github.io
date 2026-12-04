// The dashboard's Schedule tab (/dashboard/schedule/): which of the week's seven days it shows. The week itself is
// Jack's own, from a file on his laptop through the Worker (workers/now/dashboard.js), so nothing here names any of it.
// Days are Malaysia's, whatever the browser's time zone.
import { dayOf } from './dashboard.js';

/** Malaysia's day of the week at a moment: Monday 0 to Sunday 6, the order of the week's days. @param {number} ms */
export const weekday = (ms) => (new Date(Date.parse(dayOf(ms))).getUTCDay() + 6) % 7;

/**
 * The day to show: today when the tab first draws, and again once Malaysia's day has turned since it last drew (a
 * pinned tab left open overnight); otherwise the one Jack picked.
 * @param {{ picked: number, on: string } | null} shown the day shown, and Malaysia's date when it was
 * @param {number} now
 * @returns {{ picked: number, on: string }}
 */
export function dayToShow(shown, now) {
  const on = dayOf(now);
  return shown && shown.on === on ? shown : { picked: weekday(now), on };
}

/** The day ← (-1) or → (1) moves to, round the week. @param {number} picked @param {number} step */
export const stepDay = (picked, step) => (picked + step + 7) % 7;

/**
 * Which week of Jack's plan a moment is in, counting from 1 on its first Monday (Malaysia's days); null before it or
 * without one.
 * @param {string | undefined} start the plan's first Monday, YYYY-MM-DD (the Worker checks it)
 * @param {number} now
 * @returns {number | null}
 */
export function weekOf(start, now) {
  if (!start) return null;
  const days = (Date.parse(dayOf(now)) - Date.parse(start)) / 86_400_000;
  return days < 0 ? null : Math.floor(days / 7) + 1;
}
