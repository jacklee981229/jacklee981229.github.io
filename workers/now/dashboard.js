// Jack's dashboard: the snapshot of his personal projects that his laptop pushes every 15 minutes
// (C:\repos\Jack\dashboard, collect.py, whose docstring is the format), kept in the Worker's D1 database (schema.sql,
// dashboard) for his eyes only: the page /dashboard/ (src/lib/dashboard.js). The push and its checks live here, apart
// from the Worker, so they can be tested.
import { KINDS } from '../../src/lib/dashboard.js';
import { rightPassword } from './now-editor.js';

/** The most characters a push may hold: a snapshot with two months of Done (the calendar's) is about 55 KB; this
 *  leaves room for a busy pair of months. */
export const LONGEST_PUSH = 500_000;
/** How far ahead of the Worker's clock a snapshot may be dated: a laptop clock that runs fast, not a date to come. */
export const CLOCK_SLACK_MS = 5 * 60 * 1000;
// Lists are capped so one row stays well under D1's 2 MB, and words cut, not refused, as with the to-dos.
const MOST = { apps: 20, runs: 100, repos: 100, done: 2000, reminders: 20, expiries: 20 };
/** The kinds a repo can be, the page's list (the laptop's table, collect.py's KINDS, uses these keys); one the Worker
 *  doesn't know yet is kept as other, so a new kind on the laptop never stops its push. */
const KIND_KEYS = KINDS.map((k) => k.key);
const LONGEST_TEXT = 300;
/** The Schedule tab's caps (the laptop's collect.py mirrors them as SCHEDULE_MOST, so a slip shows there first) and its
 *  colours, 1 to TONES (tokens.css's --dg-sched-*). */
export const SCHEDULE_MOST = { goals: 6, legend: 6, steps: 20, cards: 6, rows: 20, columns: 6 };
export const TONES = 4;

/** @param {unknown} data @param {number} status @param {Record<string, string>} headers */
const json = (data, status, headers) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });

class Bad extends Error {}
/** @param {boolean} ok @param {string} what */
const need = (ok, what) => { if (!ok) throw new Bad(what); };

const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/;
const DAY = /^\d{4}-\d\d-\d\d$/;
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** An ISO time with its zone, as the laptop writes them. @param {unknown} v @param {string} what */
function time(v, what) {
  need(typeof v === 'string' && TIME.test(v) && !Number.isNaN(Date.parse(v)), `${what} must be an ISO time with its zone.`);
  return /** @type {string} */ (v);
}
/** @param {unknown} v @param {string} what */
const maybeTime = (v, what) => (v === null ? null : time(v, what));
/** @param {unknown} v @param {string} what */
function text(v, what, empty = true) {
  need(typeof v === 'string' && (empty || v.trim() !== ''), `${what} must be words.`);
  return /** @type {string} */ (v).trim().slice(0, LONGEST_TEXT);
}
/** Words that may be left out (null or missing): only there when given. @param {unknown} v @param {string} what */
const maybeText = (v, what) => (v === undefined || v === null ? {} : { [what]: text(v, what, false) });
/** @param {unknown} v @param {string} what */
function count(v, what) {
  need(Number.isSafeInteger(v) && /** @type {number} */ (v) >= 0, `${what} must be a whole number.`);
  return /** @type {number} */ (v);
}
/** @param {unknown} v @param {string} what @param {number} most */
function list(v, what, most) {
  need(Array.isArray(v), `${what} must be a list.`);
  need(/** @type {unknown[]} */ (v).length <= most, `${what} holds up to ${most}.`);
  return /** @type {any[]} */ (v);
}

/**
 * One part of the snapshot: what `read` makes of it, or the laptop's word that its source couldn't be read.
 * @param {any} v @param {string} name @param {(v: any) => object} read
 */
function part(v, name, read) {
  need(isObject(v), `${name} is missing.`);
  if ('error' in v) return { error: text(v.error, `${name}.error`, false) };
  return read(v);
}

const sideload = (v) => ({
  apps: list(v.apps, 'sideload.apps', MOST.apps).map((a) => ({
    app: text(a?.app, 'An app', false),
    signed_at: time(a.signed_at, 'signed_at'),
    runs_out_at: time(a.runs_out_at, 'runs_out_at'),
    failures: count(a.failures, 'failures'),
    last_error: text(a.last_error, 'last_error'),
    last_failure_at: maybeTime(a.last_failure_at, 'last_failure_at'),
    waiting_build_at: maybeTime(a.waiting_build_at, 'waiting_build_at'),
    // The repo whose card shows the signing; newer laptops send it.
    ...maybeText(a.project, 'project'),
  })),
});

const deploys = (v) => ({
  runs: list(v.runs, 'deploys.runs', MOST.runs).map((r) => {
    need(['success', 'failure', 'running'].includes(r?.state), 'A run state must be success, failure or running.');
    // The page links to it, so only GitHub's own pages get through.
    need(typeof r.url === 'string' && r.url.startsWith('https://github.com/') && r.url.length <= 500, 'A run url must be on github.com.');
    return { repo: text(r.repo, 'A repo', false), workflow: text(r.workflow, 'A workflow', false), state: r.state, at: time(r.at, 'A run time'), url: r.url };
  }),
});

const backup = (v) => ({
  last_success_at: maybeTime(v.last_success_at, 'last_success_at'),
  last_error: text(v.last_error, 'last_error'),
  last_error_at: maybeTime(v.last_error_at, 'last_error_at'),
  ...maybeText(v.project, 'project'),
});

const repos = (v) => ({
  repos: list(v.repos, 'repos.repos', MOST.repos).map((r) => ({ name: text(r?.name, 'A repo', false), uncommitted: count(r.uncommitted, 'uncommitted'), unpushed: count(r.unpushed, 'unpushed'), ...kind(r.kind) })),
});
/** A repo's kind, when the laptop sends one. @param {unknown} v */
function kind(v) {
  if (v === undefined) return {};
  need(typeof v === 'string', 'A kind must be words.');
  return { kind: KIND_KEYS.includes(/** @type {string} */ (v)) ? v : 'other' };
}

/** The to-dos the laptop put on Jack's list as reminders (a sideload to re-sign), so the page shows them under
 *  Reminders and not as to-dos. Newer laptops send them; none from an older one. @param {unknown} v */
function reminders(v) {
  if (v === undefined) return {};
  return { reminders: list(v, 'reminders', MOST.reminders).map((r) => ({ app: text(r?.app, 'A reminder app', false), project: text(r.project, 'A reminder project', false), text: text(r.text, 'A reminder', false) })) };
}

/** A real day as YYYY-MM-DD: Date.parse rolls 30 Feb over into March, so the day must come back as it went in.
 *  @param {unknown} v @param {string} what */
function realDay(v, what) {
  need(typeof v === 'string' && DAY.test(v) && !Number.isNaN(Date.parse(v)) && new Date(Date.parse(v)).toISOString().slice(0, 10) === v, `${what} must be YYYY-MM-DD.`);
  return /** @type {string} */ (v);
}

/** What Jack must renew by a day (an API key), from his list on the laptop. Newer laptops send it; none from an older
 *  one, and a list the laptop couldn't read comes as its error. @param {unknown} v */
function expiries(v) {
  if (v === undefined) return {};
  return {
    expiries: part(v, 'expiries', (e) => ({
      items: list(e.items, 'expiries.items', MOST.expiries).map((x) => ({
        title: text(x?.title, 'An expiry', false),
        expires_on: realDay(x.expires_on, 'expires_on'),
        ...maybeText(x.project, 'project'),
        ...maybeText(x.how, 'how'),
      })),
    })),
  };
}

/** One of the Schedule tab's colours. @param {unknown} v @param {string} what */
function tone(v, what) {
  need(Number.isInteger(v) && /** @type {number} */ (v) >= 1 && /** @type {number} */ (v) <= TONES, `${what} must be 1 to ${TONES}.`);
  return /** @type {number} */ (v);
}
/** @param {unknown} v @param {string} what */
const maybeTone = (v, what) => (v === undefined || v === null ? {} : { tone: tone(v, what) });

/** A card under the week: a list of rows, or a table whose rows are as wide as its head. `weeks: true` marks a table
 *  whose rows are the plan's weeks 1, 2, 3 …, its last row every week after (the tab lights the week Jack is in).
 *  @param {any} c */
function card(c) {
  need(isObject(c) && ('rows' in c) !== ('table' in c), 'A card has rows or a table.');
  need(c.weeks === undefined || c.weeks === null || typeof c.weeks === 'boolean', 'The weeks of a card must be true or false.');
  need(!c.weeks || 'table' in c, 'Only a card with a table can be weeks.');
  let body;
  if ('rows' in c) {
    body = { rows: list(c.rows, 'A card of rows', SCHEDULE_MOST.rows).map((r) => ({ title: text(r?.title, 'A row', false), words: text(r.words, 'The words of a row', false) })) };
  } else {
    const head = list(c.table?.head, 'The head of a table', SCHEDULE_MOST.columns).map((h) => text(h, 'A heading', false));
    need(head.length > 0, 'A table needs a head.');
    const rows = list(c.table.rows, 'The rows of a table', SCHEDULE_MOST.rows).map((r) => {
      need(Array.isArray(r) && r.length === head.length, 'A table row must be as wide as its head.');
      return r.map((/** @type {unknown} */ x) => text(x, 'A cell', false));
    });
    body = { table: { head, rows } };
  }
  return { title: text(c.title, 'A card', false), ...maybeTone(c.tone, 'The tone of a card'), ...maybeText(c.note, 'note'), ...(c.weeks ? { weeks: true } : {}), ...body };
}

/** The plan's first Monday, where week 1 starts; only there when given. @param {unknown} v */
function start(v) {
  if (v === undefined || v === null) return {};
  need(new Date(Date.parse(realDay(v, 'schedule.start'))).getUTCDay() === 1, 'schedule.start must be a Monday.');
  return { start: /** @type {string} */ (v) };
}

const week = (v) => {
  const days = list(v.days, 'schedule.days', 7);
  need(days.length === 7, 'schedule.days must be seven, Monday first.');
  return {
    ...start(v.start),
    goals: list(v.goals ?? [], 'schedule.goals', SCHEDULE_MOST.goals).map((g) => ({ figure: text(g?.figure, 'A goal', false), words: text(g.words, 'The words of a goal', false) })),
    legend: list(v.legend ?? [], 'schedule.legend', SCHEDULE_MOST.legend).map((l) => ({ tone: tone(l?.tone, 'The tone of a legend'), words: text(l.words, 'A legend', false) })),
    days: days.map((d) => ({
      short: text(d?.short, 'A day', false),
      name: text(d.name, 'The name of a day', false),
      word: text(d.word, 'The word of a day', false),
      tone: tone(d.tone, 'The tone of a day'),
      ...maybeText(d.at, 'at'),
      ...maybeText(d.line, 'line'),
      steps: list(d.steps, 'The steps of a day', SCHEDULE_MOST.steps).map((s) => ({
        at: text(s?.at, 'The time of a step', false),
        title: text(s.title, 'A step', false),
        ...maybeText(s.note, 'note'),
        ...maybeTone(s.tone, 'The tone of a step'),
      })),
    })),
    cards: list(v.cards ?? [], 'schedule.cards', SCHEDULE_MOST.cards).map(card),
  };
};

/** Jack's week for the dashboard's Schedule tab, from his own file on the laptop. Newer laptops send it; none from an
 *  older one or without the file. A week that doesn't look right is kept as this part's error, so one slip in his file
 *  never stops the rest of the snapshot. @param {unknown} v */
function schedule(v) {
  if (v === undefined) return {};
  try {
    return { schedule: part(v, 'schedule', week) };
  } catch (error) {
    if (error instanceof Bad) return { schedule: { error: `The schedule doesn't look right: ${error.message}` } };
    if (error instanceof TypeError) return { schedule: { error: "The schedule doesn't look right." } };
    throw error;
  }
}

const done = (v) => {
  need(typeof v.since === 'string' && DAY.test(v.since), 'done.since must be YYYY-MM-DD.');
  return {
    since: v.since,
    items: list(v.items, 'done.items', MOST.done).map((i) => {
      need(typeof i?.day === 'string' && DAY.test(i.day), 'A done day must be YYYY-MM-DD.');
      need(i.kind === 'commit' || i.kind === 'todo', 'A done kind must be commit or todo.');
      return { day: i.day, at: time(i.at, 'A done time'), project: text(i.project, 'A project', false), kind: i.kind, text: text(i.text, 'A done text') };
    }),
  };
};

/**
 * A push as the laptop sends it, checked and rebuilt from the known fields only, with when it was made in
 * milliseconds (only a newer snapshot replaces the kept one).
 * @param {string} raw the request's body @param {number} now the Worker's time, in milliseconds
 * @returns {{ snapshot: object, madeAt: number } | { error: string, status: number }}
 */
export function readDashboard(raw, now = Date.now()) {
  if (raw.length > LONGEST_PUSH) return { error: `A snapshot can be up to ${LONGEST_PUSH} characters.`, status: 413 };
  let body;
  try { body = JSON.parse(raw); } catch { return { error: 'The snapshot is not JSON.', status: 400 }; }
  try {
    need(isObject(body) && body.version === 1, 'version must be 1.');
    const madeAt = Date.parse(time(body.made_at, 'made_at'));
    need(madeAt <= now + CLOCK_SLACK_MS, "made_at is ahead of the Worker's clock.");
    const snapshot = {
      version: 1,
      made_at: body.made_at,
      sideload: part(body.sideload, 'sideload', sideload),
      deploys: part(body.deploys, 'deploys', deploys),
      backup: part(body.backup, 'backup', backup),
      repos: part(body.repos, 'repos', repos),
      done: part(body.done, 'done', done),
      ...reminders(body.reminders),
      ...expiries(body.expiries),
      ...schedule(body.schedule),
    };
    return { snapshot, madeAt };
  } catch (error) {
    if (error instanceof Bad) return { error: error.message, status: 400 };
    // A field of the wrong kind deep inside (a run that isn't an object) fails the same way.
    if (error instanceof TypeError) return { error: "The snapshot doesn't look right.", status: 400 };
    throw error;
  }
}

/**
 * The laptop's push, with its own token (DASHBOARD_PUSH_TOKEN). A browser never gets this far: any request with an
 * Origin is turned away, and PUT isn't in the preflight's methods.
 * @param {Request} request @param {any} env @param {Record<string, string>} headers @param {number} [now]
 */
export async function dashboardPush(request, env, headers, now = Date.now()) {
  if (request.headers.get('Origin')) return json({ error: 'Not allowed.' }, 403, headers);
  if (!(await rightPassword(request.headers.get('Authorization')?.replace(/^Bearer\s+/i, ''), env.DASHBOARD_PUSH_TOKEN))) return json({ error: 'Wrong token.' }, 401, headers);
  const read = readDashboard(await request.text(), now);
  if ('error' in read) return json({ error: read.error }, read.status, headers);
  // Only a newer snapshot replaces the kept one, so two pushes arriving out of order never bring back the older.
  const { meta } = await env.DB.prepare('INSERT INTO dashboard (id, snapshot, made_at) VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET snapshot = excluded.snapshot, made_at = excluded.made_at WHERE excluded.made_at > dashboard.made_at')
    .bind(JSON.stringify(read.snapshot), read.madeAt)
    .run();
  return json({ kept: meta.changes > 0 }, 200, headers);
}

/** The latest snapshot, for a browser that has logged in; null before the first push. @param {any} env @param {Record<string, string>} headers */
export async function dashboardRead(env, headers) {
  const row = await env.DB.prepare('SELECT snapshot FROM dashboard WHERE id = 1').first();
  return json({ snapshot: row ? JSON.parse(String(row.snapshot)) : null }, 200, headers);
}
