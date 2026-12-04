// Jack's dashboard as the Now editor takes a push from his laptop (workers/now/dashboard.js). Test snapshots only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLOCK_SLACK_MS, LONGEST_PUSH, SCHEDULE_MOST, TONES, dashboardPush, readDashboard } from '../workers/now/dashboard.js';

const NOW = Date.parse('2026-11-07T16:00:00+08:00');
const TOKEN = 'test-dashboard-token';
const good = {
  version: 1,
  made_at: '2026-11-07T15:59:00+08:00',
  sideload: { apps: [{ app: 'Expenses', signed_at: '2026-11-07T15:01:47+08:00', runs_out_at: '2026-11-14T15:01:47+08:00', failures: 0, last_error: '', last_failure_at: null, waiting_build_at: null }] },
  deploys: { runs: [{ repo: 'test-site', workflow: 'Test deploy', state: 'success', at: '2026-11-07T08:07:58+08:00', url: 'https://github.com/test/test/actions/runs/1' }] },
  backup: { error: "Can't read the KB backup log: test" },
  repos: { repos: [{ name: 'test-site', uncommitted: 2, unpushed: 0 }] },
  done: { since: '2026-10-26', items: [{ day: '2026-11-07', at: '2026-11-07T15:00:00+08:00', project: 'test-site', kind: 'commit', text: ' Test - a commit ' }] },
};
const raw = (over = {}) => JSON.stringify({ ...good, ...over });

/** A D1 stand-in that keeps the one row as the real upsert would. */
function fakeDb() {
  const db = { row: null };
  db.prepare = (sql) => ({
    bind: (snapshot, madeAt) => ({
      run: async () => {
        assert.match(sql, /WHERE excluded\.made_at > dashboard\.made_at/);
        const kept = !db.row || madeAt > db.row.madeAt;
        if (kept) db.row = { snapshot, madeAt };
        return { meta: { changes: kept ? 1 : 0 } };
      },
    }),
  });
  return db;
}
const put = (body, headers = {}) => new Request('https://now.test/api/dashboard', { method: 'PUT', headers, body });
const push = async (request, db = fakeDb()) => {
  const answer = await dashboardPush(request, { DB: db, DASHBOARD_PUSH_TOKEN: TOKEN }, {}, NOW);
  return { status: answer.status, data: await answer.json(), db };
};

test('a good push is kept, its words trimmed and an unreadable part kept as its error', async () => {
  const { status, data, db } = await push(put(raw(), { Authorization: `Bearer ${TOKEN}` }));
  assert.equal(status, 200);
  assert.deepEqual(data, { kept: true });
  const kept = JSON.parse(db.row.snapshot);
  assert.equal(kept.done.items[0].text, 'Test - a commit');
  assert.deepEqual(kept.backup, { error: "Can't read the KB backup log: test" });
  assert.equal(db.row.madeAt, Date.parse(good.made_at));
});

test('only a newer snapshot replaces the kept one', async () => {
  const db = fakeDb();
  const auth = { Authorization: `Bearer ${TOKEN}` };
  await push(put(raw(), auth), db);
  assert.deepEqual((await push(put(raw({ made_at: '2026-11-07T15:44:00+08:00' }), auth), db)).data, { kept: false });
  assert.deepEqual((await push(put(raw({ made_at: '2026-11-07T16:01:00+08:00' }), auth), db)).data, { kept: true });
});

test('no token or a wrong one is refused, and nothing is kept', async () => {
  for (const headers of [{}, { Authorization: 'Bearer ' }, { Authorization: 'Bearer wrong-token' }, { Authorization: TOKEN.slice(1) }]) {
    const { status, db } = await push(put(raw(), headers));
    assert.equal(status, 401, JSON.stringify(headers));
    assert.equal(db.row, null);
  }
});

test('a browser is refused even with the right token', async () => {
  const { status, db } = await push(put(raw(), { Authorization: `Bearer ${TOKEN}`, Origin: 'http://localhost:4321' }));
  assert.equal(status, 403);
  assert.equal(db.row, null);
});

test('a push over the limit is refused as too big', async () => {
  const big = raw({ done: { since: '2026-10-26', items: [{ ...good.done.items[0], text: 'x'.repeat(LONGEST_PUSH) }] } });
  const { status, db } = await push(put(big, { Authorization: `Bearer ${TOKEN}` }));
  assert.equal(status, 413);
  assert.equal(db.row, null);
});

test('a snapshot that does not look right is refused', () => {
  const app = good.sideload.apps[0];
  const run = good.deploys.runs[0];
  const item = good.done.items[0];
  for (const over of [
    { version: 2 },
    { made_at: '2026-11-07 15:59' },
    { made_at: '2026-11-07T15:59:00' },
    { sideload: undefined },
    { sideload: { apps: 'none' } },
    { sideload: { apps: [{ ...app, runs_out_at: 'soon' }] } },
    { sideload: { apps: [{ ...app, failures: -1 }] } },
    { sideload: { apps: [null] } },
    { deploys: { runs: [{ ...run, state: 'passed' }] } },
    { deploys: { runs: [{ ...run, url: 'javascript:alert(1)' }] } },
    { deploys: { runs: [{ ...run, url: 'https://github.com.evil.test/x' }] } },
    { backup: { error: '  ' } },
    { backup: { last_success_at: 5, last_error: '', last_error_at: null } },
    { repos: { repos: [{ name: 'test-site', uncommitted: 1.5, unpushed: 0 }] } },
    { done: { since: '2026-10-26', items: [{ ...item, kind: 'push' }] } },
    { done: { since: 'last week', items: [] } },
  ]) {
    assert.ok('error' in readDashboard(raw(over), NOW), JSON.stringify(over));
  }
  assert.ok('error' in readDashboard('not json', NOW));
  assert.ok('error' in readDashboard('[]', NOW));
});

test('a snapshot dated ahead of the clock is refused, within the slack it is kept', () => {
  const at = (ms) => new Date(ms).toISOString();
  assert.ok('error' in readDashboard(raw({ made_at: at(NOW + CLOCK_SLACK_MS + 1000) }), NOW));
  assert.ok('snapshot' in readDashboard(raw({ made_at: at(NOW + CLOCK_SLACK_MS) }), NOW));
});

test('only the known fields are kept', () => {
  const { snapshot } = readDashboard(raw({ extra: 'x', repos: { repos: [{ name: 'test-site', uncommitted: 0, unpushed: 1, secret: 'x' }] } }), NOW);
  assert.equal('extra' in snapshot, false);
  assert.deepEqual(snapshot.repos.repos[0], { name: 'test-site', uncommitted: 0, unpushed: 1 });
});

test('a newer laptop’s kinds, projects and reminders are kept; an older one’s snapshot still is', () => {
  const app = good.sideload.apps[0];
  const reminder = { app: 'Expenses', project: 'test-app', text: ' 重新 sideload Expenses（11-14 15:01 到期） ' };
  const { snapshot } = readDashboard(raw({
    sideload: { apps: [{ ...app, project: 'test-app' }, { ...app, app: 'Other', project: null }] },
    backup: { last_success_at: null, last_error: '', last_error_at: null, project: 'test-kb' },
    repos: { repos: [{ name: 'test-site', uncommitted: 0, unpushed: 0, kind: 'web' }, { name: 'test-new', uncommitted: 0, unpushed: 0, kind: 'robots' }] },
    reminders: [reminder],
  }), NOW);
  assert.deepEqual(snapshot.sideload.apps.map((a) => a.project), ['test-app', undefined]);
  assert.equal('project' in snapshot.sideload.apps[1], false);
  assert.equal(snapshot.backup.project, 'test-kb');
  // A kind the Worker doesn't know yet is kept as other, so the push isn't refused.
  assert.deepEqual(snapshot.repos.repos.map((r) => r.kind), ['web', 'other']);
  assert.deepEqual(snapshot.reminders, [{ ...reminder, text: '重新 sideload Expenses（11-14 15:01 到期）' }]);

  const old = readDashboard(raw(), NOW).snapshot;
  assert.equal('reminders' in old, false);
  assert.equal('kind' in old.repos.repos[0], false);
  assert.equal('project' in old.sideload.apps[0], false);
});

test('a newer laptop’s expiries are kept, or its word that it could not read them; an older one has none', () => {
  const key = { title: ' Renew the Now editor’s keys ', expires_on: '2027-10-12', project: 'jacks-space', how: 'In jacks-space: npx wrangler secret put', extra: 'x' };
  const { snapshot } = readDashboard(raw({ expiries: { items: [key, { title: 'Domain', expires_on: '2027-03-01', project: null }] } }), NOW);
  assert.deepEqual(snapshot.expiries, { items: [
    { title: 'Renew the Now editor’s keys', expires_on: '2027-10-12', project: 'jacks-space', how: 'In jacks-space: npx wrangler secret put' },
    { title: 'Domain', expires_on: '2027-03-01' },
  ] });
  const unread = readDashboard(raw({ expiries: { error: "Can't read the expiry list: row 2 in expiries.json needs a title" } }), NOW).snapshot;
  assert.deepEqual(unread.expiries, { error: "Can't read the expiry list: row 2 in expiries.json needs a title" });
  assert.equal('expiries' in readDashboard(raw(), NOW).snapshot, false);
});

test('new fields that do not look right are refused', () => {
  const app = good.sideload.apps[0];
  const day = { title: 'Key', expires_on: '2027-10-12' };
  for (const over of [
    { expiries: [day] },
    { expiries: { items: [{ ...day, title: ' ' }] } },
    { expiries: { items: [{ ...day, expires_on: '2027-02-30' }] } },
    { expiries: { items: [{ ...day, expires_on: '12 Oct 2027' }] } },
    { expiries: { items: [{ ...day, how: 5 }] } },
    { expiries: { items: Array.from({ length: 21 }, () => day) } },
    { repos: { repos: [{ name: 'test-site', uncommitted: 0, unpushed: 0, kind: 3 }] } },
    { sideload: { apps: [{ ...app, project: '' }] } },
    { reminders: 'none' },
    { reminders: [{ app: 'Expenses', project: 'test-app', text: '' }] },
    { reminders: [null] },
    { reminders: Array.from({ length: 21 }, () => ({ app: 'a', project: 'b', text: 'c' })) },
  ]) {
    assert.ok('error' in readDashboard(raw(over), NOW), JSON.stringify(over).slice(0, 120));
  }
});

/** A whole test week as the laptop sends it: made-up words only (Jack's real week is private). */
const week = (over = {}) => ({
  goals: [{ figure: '42', words: 'test goal' }],
  legend: [{ tone: 1, words: 'Test A' }, { tone: 2, words: 'Test B' }],
  days: Array.from({ length: 7 }, (_, i) => ({ short: `D${i + 1}`, name: `Test day ${i + 1}`, tone: 1 + (i % 2), word: 'Test A', steps: [{ at: '06:05', title: 'Test step' }] })),
  cards: [
    { title: 'Test rows', tone: 2, rows: [{ title: 'Test row', words: 'Test words' }] },
    { title: 'Test table', table: { head: ['Test', 'Figure'], rows: [['Test row', '3']] }, note: 'Test note' },
  ],
  ...over,
});

test('a newer laptop’s week is kept, its words trimmed and unknown fields dropped; an older one has none', () => {
  const days = week().days;
  days[0] = { ...days[0], at: ' 06:05 ', line: 'Test line', extra: 'dropped', steps: [{ at: '06:05', title: ' Test step ', note: 'Test note', tone: 2, extra: 1 }] };
  const { snapshot } = readDashboard(raw({ schedule: week({ days, extra: 'dropped' }) }), NOW);
  assert.deepEqual(snapshot.schedule.days[0], { short: 'D1', name: 'Test day 1', word: 'Test A', tone: 1, at: '06:05', line: 'Test line', steps: [{ at: '06:05', title: 'Test step', note: 'Test note', tone: 2 }] });
  assert.deepEqual(snapshot.schedule.cards, week().cards);
  assert.deepEqual(Object.keys(snapshot.schedule), ['goals', 'legend', 'days', 'cards']);
  assert.equal('schedule' in readDashboard(raw(), NOW).snapshot, false);
  const bare = readDashboard(raw({ schedule: { days: week().days } }), NOW).snapshot.schedule;
  assert.deepEqual([bare.goals, bare.legend, bare.cards], [[], [], []]);
});

test('a week’s start (a Monday) and a table of weeks are kept; weeks: false is left out', () => {
  const cards = [{ ...week().cards[1], weeks: true }, { ...week().cards[1], weeks: false }];
  const { schedule } = readDashboard(raw({ schedule: week({ start: '2026-03-02', cards }) }), NOW).snapshot;
  assert.equal(schedule.start, '2026-03-02');
  assert.equal(Object.keys(schedule)[0], 'start');
  assert.deepEqual(schedule.cards, [{ ...week().cards[1], weeks: true }, week().cards[1]]);
  assert.equal('start' in readDashboard(raw({ schedule: week({ start: null }) }), NOW).snapshot.schedule, false);
});

test('the laptop’s word that it could not read the week is kept', () => {
  const error = "Can't read the schedule: day 3 in schedule.json needs word";
  assert.deepEqual(readDashboard(raw({ schedule: { error } }), NOW).snapshot.schedule, { error });
});

test('a week that does not look right becomes its own error, and the rest of the push is still kept', () => {
  const days = week().days;
  const day = (over) => week({ days: days.map((d, i) => (i === 2 ? { ...d, ...over } : d)) });
  for (const bad of [
    null,
    'a week',
    week({ days: days.slice(0, 6) }),
    day({ word: ' ' }),
    day({ tone: 5 }),
    day({ tone: 1.5 }),
    day({ steps: [{ at: '06:05' }] }),
    day({ steps: Array.from({ length: 21 }, () => ({ at: '06:05', title: 'x' })) }),
    day({ steps: [{ at: '06:05', title: 'x', tone: 0 }] }),
    day({ note: undefined, steps: [{ at: '06:05', title: 'x', note: '' }] }),
    week({ goals: Array.from({ length: 7 }, () => ({ figure: '1', words: 'x' })) }),
    week({ cards: [{ title: 'Test' }] }),
    week({ cards: [{ title: 'Test', rows: [], table: { head: ['a'], rows: [] } }] }),
    week({ cards: [{ title: 'Test', table: { head: ['a', 'b'], rows: [['only one']] } }] }),
    week({ cards: [{ title: 'Test', table: { head: [], rows: [] } }] }),
    week({ cards: Array.from({ length: 7 }, () => week().cards[0]) }),
    week({ legend: [{ tone: 9, words: 'x' }] }),
    week({ legend: Array.from({ length: SCHEDULE_MOST.legend + 1 }, () => ({ tone: 1, words: 'x' })) }),
    week({ cards: [{ title: 'Test', rows: Array.from({ length: SCHEDULE_MOST.rows + 1 }, () => ({ title: 'x', words: 'y' })) }] }),
    week({ cards: [{ title: 'Test', table: { head: Array.from({ length: SCHEDULE_MOST.columns + 1 }, () => 'h'), rows: [] } }] }),
    week({ legend: [{ tone: TONES + 1, words: 'x' }] }),
    // A start that isn't a Monday, a real day, or a day at all; weeks on a card of rows, or not true or false.
    week({ start: '2026-03-03' }),
    week({ start: '2026-02-30' }),
    week({ start: '2 Mar 2026' }),
    week({ start: 20260302 }),
    week({ cards: [{ ...week().cards[0], weeks: true }] }),
    week({ cards: [{ ...week().cards[1], weeks: 'yes' }] }),
  ]) {
    const read = readDashboard(raw({ schedule: bad }), NOW);
    assert.ok('snapshot' in read, JSON.stringify(bad)?.slice(0, 120));
    assert.match(read.snapshot.schedule.error, /^The schedule doesn't look right/, JSON.stringify(bad)?.slice(0, 120));
    assert.deepEqual(read.snapshot.repos, readDashboard(raw(), NOW).snapshot.repos);
  }
});
