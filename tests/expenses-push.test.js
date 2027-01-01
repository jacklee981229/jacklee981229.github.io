// A month's report as the Now editor takes it from Jack's laptop (workers/now/expenses.js). Made-up months only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LONGEST_MONTH, expensesPush, expensesRead, readMonth } from '../workers/now/expenses.js';

const TOKEN = 'test-dashboard-token';
const look = { iconKey: 'others', color: '#12AB34' };
const good = {
  month: '2031-02', days: 28, incomeMinor: 1000, totalMinor: 400, fixedMinor: 100, dailyMinor: 300, savedMinor: 600, savedPct: 60, count: 2, spendDays: 1, dailyAvgMinor: 11,
  biggestDay: { date: '2031-02-03', amountMinor: 300 }, changePct: 100,
  prev: { month: '2031-01', totalMinor: 200, fixedMinor: 100, dailyMinor: 100, count: 1, items: [{ date: '2031-01-05', note: 'Test tea', category: 'Tea', amountMinor: 200 }] },
  categories: [{ ...look, name: 'Tea', amountMinor: 400, count: 2, sharePct: 100, prevMinor: 200, changePct: 100 }],
  dropped: [], top: [{ date: '2031-02-03', note: ' Test kettle ', category: 'Tea', color: '#12AB34', amountMinor: 300 }], repeats: [],
  items: [{ date: '2031-02-03', note: 'Test kettle', category: 'Tea', amountMinor: 300 }, { date: '2031-02-01', note: 'Test rent', category: 'Tea', amountMinor: 100, fixed: true }],
  warnings: [{ label: 'Kites', amountMinor: 300, limitMinor: 200 }],
  take: { headline: 'Test headline', points: [{ text: 'Test point', category: null }] }, summary: 'Test summary',
  source: { backupAt: '2031-03-01T00:10+08:00', backupCount: 3 },
};
const raw = (over = {}) => JSON.stringify({ ...good, ...over });

function fakeDb() {
  const rows = new Map();
  return {
    rows,
    prepare: (sql) => ({
      bind: (...values) => ({
        run: async () => { assert.match(sql, /ON CONFLICT \(month\) DO UPDATE/); rows.set(values[0], values[1]); },
        all: async () => ({ results: [...rows].sort(([a], [b]) => b.localeCompare(a)).slice(0, values[0]).map(([, report]) => ({ report })) }),
      }),
    }),
  };
}
const push = async (body, db = fakeDb(), headers = { Authorization: `Bearer ${TOKEN}` }) => {
  const answer = await expensesPush(new Request('https://now.test/api/expenses', { method: 'PUT', headers, body }), { DB: db, DASHBOARD_PUSH_TOKEN: TOKEN }, {}, 1);
  return { status: answer.status, data: await answer.json(), db };
};

test('a good month is kept, and read back oldest first', async () => {
  const { status, data, db } = await push(raw());
  assert.equal(status, 200);
  assert.deepEqual(data, { month: '2031-02', totalMinor: 400 });
  await push(raw({ month: '2031-01', prev: null, items: [{ date: '2031-01-09', note: 'x', category: 'Tea', amountMinor: 400 }] }), db);
  const { months } = await (await expensesRead({ DB: db }, {})).json();
  assert.deepEqual(months.map((m) => m.month), ['2031-01', '2031-02']);
  assert.equal(months[1].top[0].note, 'Test kettle');
  assert.equal(months[1].summary, 'Test summary');
  assert.deepEqual(months[1].items.map((i) => i.fixed), [undefined, true]);
});

test('the same month again replaces it', async () => {
  const { db } = await push(raw());
  await push(raw({ summary: 'Newer' }), db);
  assert.equal(db.rows.size, 1);
  assert.equal(JSON.parse(db.rows.get('2031-02')).summary, 'Newer');
});

test('no token, a wrong one or a browser is refused, and nothing is kept', async () => {
  for (const [headers, status] of [[{}, 401], [{ Authorization: 'Bearer wrong' }, 401], [{ Authorization: `Bearer ${TOKEN}`, Origin: 'https://now.test' }, 403]]) {
    const got = await push(raw(), fakeDb(), headers);
    assert.equal(got.status, status);
    assert.equal(got.db.rows.size, 0);
  }
});

test('a month whose lists do not add up, or hold another month, is refused', async () => {
  for (const over of [{ totalMinor: 401 }, { items: good.items.slice(1) }, { items: [{ ...good.items[0], date: '2031-03-03' }, good.items[1]] }, { prev: { ...good.prev, totalMinor: 1 } },
    { categories: [{ ...good.categories[0], amountMinor: 399 }] }, { categories: [{ ...good.categories[0], prevMinor: 199 }] },
    { items: [good.items[0], { ...good.items[1], category: 'Maps' }], categories: [{ ...good.categories[0], amountMinor: 300 }] },
    { prev: { ...good.prev, items: [{ ...good.prev.items[0], category: 'Maps' }] }, categories: [{ ...good.categories[0], prevMinor: null }] }]) {
    const got = await push(raw(over));
    assert.equal(got.status, 400);
    assert.equal(got.db.rows.size, 0);
  }
});

test('fields of the wrong kind are refused, and unknown ones dropped', () => {
  for (const over of [{ month: '2031-13' }, { totalMinor: 400.5 }, { incomeMinor: 0 }, { categories: [null] }, { categories: [{ ...good.categories[0], color: 'red;}' }] }, { categories: [{ ...good.categories[0], iconKey: '../x' }] }, { items: undefined }]) assert.equal(readMonth(raw(over)).status, 400, JSON.stringify(over));
  assert.equal(readMonth('not json').status, 400);
  assert.equal(readMonth('x'.repeat(LONGEST_MONTH + 1)).status, 413);
  assert.ok(!('extra' in readMonth(raw({ extra: 1 })).report));
});

test('a month without words, warnings or a month before is fine', () => {
  const { report } = readMonth(raw({ take: undefined, summary: undefined, warnings: undefined, prev: null, changePct: null }));
  assert.equal(report.prev, null);
  assert.deepEqual(report.warnings, []);
  assert.ok(!('take' in report) && !('summary' in report));
});
