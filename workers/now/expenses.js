// Jack's monthly expenses report for the dashboard's Expenses tab (/dashboard/expenses/): one row per month in the
// Worker's D1 database (schema.sql, expense_months), pushed from his laptop once the month's words are written
// (C:\repos\Jack\dashboard, push_expenses.py), and read only after the login. Money is in integer sen throughout. The
// checks live here, apart from the Worker, so they can be tested.
import { rightPassword } from './now-editor.js';

/** The most characters a push may hold: a month with every expense of it and of the month before is about 20 KB. */
export const LONGEST_MONTH = 200_000;
/** shortcut: every month is sent at once, the newest this many, when a few months are ~20 KB each; send one month at a
 *  time if the tab gets slow to load. */
export const MONTHS_SHOWN = 24;
const MOST = { items: 1000, categories: 60, top: 10, repeats: 10, points: 4, warnings: 10 };
const LONGEST_TEXT = 300;
const LONGEST_SUMMARY = 1000;

/** @param {unknown} data @param {number} status @param {Record<string, string>} headers */
const json = (data, status, headers) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });

class Bad extends Error {}
/** @param {boolean} ok @param {string} what */
const need = (ok, what) => { if (!ok) throw new Bad(what); };
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-\d\d-\d\d$/;
const COLOUR = /^#[0-9A-Fa-f]{6}$/;
const KEY = /^[a-z_]{1,30}$/;
const missing = (v) => v === undefined || v === null;

/** @param {unknown} v @param {string} what @param {number} [longest] */
function text(v, what, longest = LONGEST_TEXT) {
  need(typeof v === 'string', `${what} must be words.`);
  return /** @type {string} */ (v).trim().slice(0, longest);
}
/** @param {unknown} v @param {string} what @param {RegExp} shape */
function shaped(v, what, shape) {
  need(typeof v === 'string' && shape.test(v), `${what} doesn't look right.`);
  return /** @type {string} */ (v);
}
/** A whole number, below zero too (a month over the pay). @param {unknown} v @param {string} what */
function whole(v, what) {
  need(Number.isSafeInteger(v), `${what} must be a whole number.`);
  return /** @type {number} */ (v);
}
/** @param {unknown} v @param {string} what */
const maybeWhole = (v, what) => (missing(v) ? null : whole(v, what));
/** @param {unknown} v @param {string} what @param {number} most */
function list(v, what, most) {
  need(Array.isArray(v), `${what} must be a list.`);
  need(/** @type {unknown[]} */ (v).length <= most, `${what} holds up to ${most}.`);
  return /** @type {any[]} */ (v);
}
/** @param {any} o @param {string[]} keys */
const wholes = (o, keys) => Object.fromEntries(keys.map((k) => [k, whole(o[k], k)]));

/** Every expense of a month; together they must be its total, or the tab's lists wouldn't add up.
 *  @param {any} v @param {string} what @param {string} month @param {number} total */
function items(v, what, month, total) {
  const rows = list(v, what, MOST.items).map((i) => ({
    date: shaped(i?.date, `The day in ${what}`, DAY),
    note: text(i.note, `A note in ${what}`),
    category: text(i.category, `A category in ${what}`),
    amountMinor: whole(i.amountMinor, `An amount in ${what}`),
    ...(i.fixed === true ? { fixed: true } : {}),
  }));
  need(rows.every((i) => i.date.startsWith(`${month}-`)), `${what} holds a day outside ${month}.`);
  need(rows.reduce((sum, i) => sum + i.amountMinor, 0) === total, `${what} doesn't add up to the total.`);
  return rows;
}

const look = (c) => ({ name: text(c?.name, 'A category'), iconKey: shaped(c.iconKey, 'iconKey', KEY), color: shaped(c.color, 'color', COLOUR) });

/** @param {any} p */
function previous(p) {
  if (missing(p)) return null;
  const month = shaped(p.month, 'prev.month', MONTH);
  const sums = wholes(p, ['totalMinor', 'fixedMinor', 'dailyMinor', 'count']);
  return { month, ...sums, items: items(p.items, 'prev.items', month, sums.totalMinor) };
}

/** @param {any} t */
function take(t) {
  if (missing(t)) return {};
  return {
    take: {
      headline: text(t.headline, 'The headline'),
      points: list(t.points, 'points', MOST.points).map((p) => ({ text: text(p?.text, 'A point'), category: missing(p.category) ? null : text(p.category, 'The category of a point') })),
    },
  };
}

/**
 * A month as the laptop sends it, checked and rebuilt from the known fields only.
 * @param {string} raw the request's body
 * @returns {{ report: any } | { error: string, status: number }}
 */
export function readMonth(raw) {
  if (raw.length > LONGEST_MONTH) return { error: `A month can be up to ${LONGEST_MONTH} characters.`, status: 413 };
  let b;
  try { b = JSON.parse(raw); } catch { return { error: 'The month is not JSON.', status: 400 }; }
  try {
    const month = shaped(b?.month, 'month', MONTH);
    const sums = wholes(b, ['days', 'incomeMinor', 'totalMinor', 'fixedMinor', 'dailyMinor', 'savedMinor', 'count', 'spendDays', 'dailyAvgMinor']);
    need(sums.incomeMinor > 0, 'incomeMinor must be above zero.');
    const report = {
      month,
      ...sums,
      savedPct: maybeWhole(b.savedPct, 'savedPct'),
      changePct: maybeWhole(b.changePct, 'changePct'),
      biggestDay: missing(b.biggestDay) ? null : { date: shaped(b.biggestDay.date, 'biggestDay.date', DAY), amountMinor: whole(b.biggestDay.amountMinor, 'biggestDay.amountMinor') },
      prev: previous(b.prev),
      categories: list(b.categories, 'categories', MOST.categories).map((c) => ({ ...look(c), ...wholes(c, ['amountMinor', 'count', 'sharePct']), prevMinor: maybeWhole(c.prevMinor, 'prevMinor'), changePct: maybeWhole(c.changePct, 'changePct') })),
      dropped: list(b.dropped ?? [], 'dropped', MOST.categories).map((c) => ({ ...look(c), prevMinor: whole(c.prevMinor, 'prevMinor') })),
      top: list(b.top ?? [], 'top', MOST.top).map((t) => ({ date: shaped(t?.date, 'top.date', DAY), note: text(t.note, 'A note'), category: text(t.category, 'A category'), color: shaped(t.color, 'color', COLOUR), amountMinor: whole(t.amountMinor, 'amountMinor') })),
      repeats: list(b.repeats ?? [], 'repeats', MOST.repeats).map((r) => ({ note: text(r?.note, 'A note'), ...wholes(r, ['count', 'totalMinor', 'days']) })),
      items: items(b.items, 'items', month, sums.totalMinor),
      warnings: list(b.warnings ?? [], 'warnings', MOST.warnings).map((w) => ({ label: text(w?.label ?? w?.kind, 'The label of a warning'), ...wholes(w, ['amountMinor', 'limitMinor']) })),
      ...take(b.take),
      ...(missing(b.summary) ? {} : { summary: text(b.summary, 'The summary', LONGEST_SUMMARY) }),
      ...(missing(b.dataNote) ? {} : { dataNote: text(b.dataNote, 'dataNote') }),
      ...(missing(b.source) ? {} : { source: { backupAt: text(b.source.backupAt, 'source.backupAt') } }),
    };
    // The tab lists a category's expenses under its sum, in both months, so each list must come to it, and no expense
    // may sit in a category the tab doesn't show.
    const now = new Set(report.categories.map((c) => c.name));
    const before = new Set([...now, ...report.dropped.map((c) => c.name)]);
    for (const i of report.items) need(now.has(i.category), `${i.category} has expenses but isn't in the categories.`);
    for (const i of report.prev?.items ?? []) need(before.has(i.category), `${i.category} had expenses the month before but isn't in the categories.`);
    const sumOf = (/** @type {any} */ of, /** @type {string} */ name) => of.items.reduce((/** @type {number} */ sum, /** @type {any} */ i) => sum + (i.category === name ? i.amountMinor : 0), 0);
    for (const c of report.categories) need(sumOf(report, c.name) === c.amountMinor, `The expenses of ${c.name} don't add up to its sum.`);
    if (report.prev) for (const c of [...report.categories, ...report.dropped]) need(sumOf(report.prev, c.name) === (c.prevMinor ?? 0), `The month before's expenses of ${c.name} don't add up to its sum.`);
    return { report };
  } catch (error) {
    if (error instanceof Bad) return { error: error.message, status: 400 };
    // A field of the wrong kind deep inside (a category that isn't an object) fails the same way.
    if (error instanceof TypeError) return { error: "The month doesn't look right.", status: 400 };
    throw error;
  }
}

/**
 * The laptop's push of one month, with the dashboard's push token; the same month again replaces it. A browser never
 * gets this far: any request with an Origin is turned away, and PUT isn't in the preflight's methods.
 * @param {Request} request @param {any} env @param {Record<string, string>} headers @param {number} [now]
 */
export async function expensesPush(request, env, headers, now = Date.now()) {
  if (request.headers.get('Origin')) return json({ error: 'Not allowed.' }, 403, headers);
  if (!(await rightPassword(request.headers.get('Authorization')?.replace(/^Bearer\s+/i, ''), env.DASHBOARD_PUSH_TOKEN))) return json({ error: 'Wrong token.' }, 401, headers);
  const read = readMonth(await request.text());
  if ('error' in read) return json({ error: read.error }, read.status, headers);
  await env.DB.prepare('INSERT INTO expense_months (month, report, pushed_at) VALUES (?, ?, ?) ON CONFLICT (month) DO UPDATE SET report = excluded.report, pushed_at = excluded.pushed_at')
    .bind(read.report.month, JSON.stringify(read.report), now)
    .run();
  return json({ month: read.report.month, totalMinor: read.report.totalMinor }, 200, headers);
}

/** The months, oldest first, for a browser that has logged in. @param {any} env @param {Record<string, string>} headers */
export async function expensesRead(env, headers) {
  const { results } = await env.DB.prepare('SELECT report FROM expense_months ORDER BY month DESC LIMIT ?').bind(MONTHS_SHOWN).all();
  return json({ months: results.map((/** @type {any} */ r) => JSON.parse(String(r.report))).reverse() }, 200, headers);
}
