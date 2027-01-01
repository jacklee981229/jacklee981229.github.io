// The dashboard's Expenses tab (/dashboard/expenses/): the sums and words it works out from a month's report. The
// reports are Jack's own, pushed from his laptop through the Worker (workers/now/expenses.js), so nothing here names a
// shop or an amount. Money is in integer sen; only rm() and rmShort() turn it into words.

/** @typedef {{ name: string, iconKey: string, color: string, amountMinor: number, count: number, sharePct: number, prevMinor: number | null, changePct: number | null }} Category */
/** @typedef {{ date: string, note: string, category: string, amountMinor: number, fixed?: boolean }} Item */

/** RM1,234.50 @param {number} sen */
export function rm(sen) {
  const whole = Math.abs(sen);
  return `${sen < 0 ? '-' : ''}RM${Math.floor(whole / 100).toLocaleString('en-US')}.${String(whole % 100).padStart(2, '0')}`;
}
/** RM1,235, for a chart's labels and round limits. @param {number} sen */
export const rmShort = (sen) => `RM${Math.round(sen / 100).toLocaleString('en-US')}`;

/** @param {string} id YYYY-MM */
export const monthShort = (id) => `${Number(id.slice(5))}月`;
/** @param {string} id YYYY-MM */
export const monthName = (id) => `${id.slice(0, 4)}年${monthShort(id)}`;
/** @param {string} day YYYY-MM-DD */
export const dayName = (day) => `${Number(day.slice(5, 7))}月${Number(day.slice(8))}日`;

/** A limit passed; what it's for comes with it, as Jack's limits are his own. @param {{ label: string, amountMinor: number, limitMinor: number }} w */
export const warningWords = (w) => `${w.label} ${rm(w.amountMinor)}，超过上限 ${rmShort(w.limitMinor)}，多了 ${rm(w.amountMinor - w.limitMinor)}`;

/** A change's sticker: its words and which way it went. Null when there's nothing to compare with.
 *  @param {number | null} pct @returns {{ words: string, way: 'up' | 'down' | 'flat' } | null} */
export function change(pct) {
  if (pct === null) return null;
  return { words: `${pct > 0 ? '↑' : pct < 0 ? '↓' : ''}${Math.abs(pct)}%`, way: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat' };
}

/** How much of the pay the fixed and daily spending take, in percent, together never past the whole.
 *  @param {{ incomeMinor: number, fixedMinor: number, dailyMinor: number }} r */
export function paySplit(r) {
  const fixed = Math.min(100, (r.fixedMinor / r.incomeMinor) * 100);
  return { fixed, daily: Math.max(0, Math.min(100 - fixed, (r.dailyMinor / r.incomeMinor) * 100)) };
}

/** The smallest slice of the ring, in degrees, so a small category still reads as a piece. */
export const LEAST_SLICE = 15;
/** Each category's slice in degrees, 360 in all: by amount, the small ones raised to LEAST_SLICE and the others giving
 *  up the room. @param {number[]} amounts all above zero */
export function sliceAngles(amounts) {
  const small = new Set();
  for (;;) {
    const rest = amounts.reduce((sum, a, i) => (small.has(i) ? sum : sum + a), 0);
    const room = 360 - small.size * LEAST_SLICE;
    const angles = amounts.map((a, i) => (small.has(i) ? LEAST_SLICE : (a / rest) * room));
    const more = angles.findIndex((angle, i) => !small.has(i) && angle < LEAST_SLICE);
    // So many categories that the least slices alone fill the ring: all the same size.
    if ((small.size + 1) * LEAST_SLICE > 360) return amounts.map(() => 360 / amounts.length);
    if (more < 0) return angles;
    small.add(more);
  }
}

/** The comparison's rows: this month's categories in order, then the ones only the month before had.
 *  @param {{ categories: Category[], dropped: { name: string, iconKey: string, color: string, prevMinor: number }[] }} r */
export const compareRows = (r) => [
  ...r.categories.map((c) => ({ name: c.name, iconKey: c.iconKey, color: c.color, now: /** @type {number | null} */ (c.amountMinor), before: c.prevMinor, pct: c.changePct, state: c.prevMinor === null ? 'new' : 'both' })),
  ...r.dropped.map((d) => ({ name: d.name, iconKey: d.iconKey, color: d.color, now: null, before: /** @type {number | null} */ (d.prevMinor), pct: null, state: 'gone' })),
];

/** One category's expenses, largest first, as the laptop sends them. @param {Item[]} items @param {string} name */
export const itemsOf = (items, name) => items.filter((i) => i.category === name);

/** What a note calls its shop or app: the words before the first " - ", as the laptop's repeat_key groups them.
 *  @param {string} note */
const habitOf = (note) => note.split(/ - | -$/)[0].trim();
/** The expenses behind a habit, newest first; the fixed ones aren't habits. @param {Item[]} items @param {string} habit */
export const habitItems = (items, habit) => items.filter((i) => !i.fixed && habitOf(i.note).toLowerCase() === habit.toLowerCase()).sort((a, b) => b.date.localeCompare(a.date));
/** What an expense of a habit says beyond the habit's name, which its list already carries. @param {string} note */
export const beyondHabit = (note) => note.slice(habitOf(note).length).replace(/^ -\s*/, '').trim() || note;
/** A day's expenses, largest first as they come; the fixed ones aren't the day's doing. @param {Item[]} items @param {string} day */
export const dayItems = (items, day) => items.filter((i) => !i.fixed && i.date === day);

/** The bars of the months chart: every report's month, plus the month before the first, which has no report of its own.
 *  @param {any[]} reports oldest first @param {number} [most] */
export function monthBars(reports, most = 12) {
  const bars = reports.map((r) => ({ id: r.month, total: r.totalMinor, fixed: r.fixedMinor, report: true }));
  const before = reports[0]?.prev;
  if (before) bars.unshift({ id: before.month, total: before.totalMinor, fixed: before.fixedMinor, report: false });
  return bars.slice(-most);
}
