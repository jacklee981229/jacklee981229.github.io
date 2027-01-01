// The sums behind the dashboard's Expenses tab (src/lib/expenses.js). Made-up months only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEAST_SLICE, beyondHabit, change, compareRows, dayItems, dayName, habitItems, itemsOf, monthBars, monthName, paySplit, rm, rmShort, sliceAngles, warningWords } from '../src/lib/expenses.js';

test('sen become RM with two decimals, never through a fraction', () => {
  assert.equal(rm(123450), 'RM1,234.50');
  assert.equal(rm(5), 'RM0.05');
  assert.equal(rm(-100099), '-RM1,000.99');
  assert.equal(rmShort(123450), 'RM1,235');
});

test('months and days read in Chinese, without leading zeros', () => {
  assert.equal(monthName('2031-02'), '2031年2月');
  assert.equal(dayName('2031-02-09'), '2月9日');
});

test('a change says which way it went, and nothing when there is nothing to compare', () => {
  assert.deepEqual(change(12), { words: '↑12%', way: 'up' });
  assert.deepEqual(change(-3), { words: '↓3%', way: 'down' });
  assert.deepEqual(change(0), { words: '0%', way: 'flat' });
  assert.equal(change(null), null);
});

test('a warning names the amount, the limit and how far past it', () => {
  assert.equal(warningWords({ label: 'Kites', amountMinor: 70001, limitMinor: 70000 }), 'Kites RM700.01，超过上限 RM700，多了 RM0.01');
});

test('the pay split never runs past the pay', () => {
  assert.deepEqual(paySplit({ incomeMinor: 1000, fixedMinor: 250, dailyMinor: 500 }), { fixed: 25, daily: 50 });
  assert.deepEqual(paySplit({ incomeMinor: 1000, fixedMinor: 400, dailyMinor: 900 }), { fixed: 40, daily: 60 });
  assert.deepEqual(paySplit({ incomeMinor: 1000, fixedMinor: 1400, dailyMinor: 10 }), { fixed: 100, daily: 0 });
});

test('the ring always closes, and no slice is thinner than the least', () => {
  for (const amounts of [[1], [1, 1], [90000, 1, 1, 1], [500, 300, 20, 20, 10, 9, 1], Array(24).fill(7), Array(40).fill(3)]) {
    const angles = sliceAngles(amounts);
    assert.ok(Math.abs(angles.reduce((a, b) => a + b, 0) - 360) < 1e-6, String(amounts.length));
    if (amounts.length <= 24) assert.ok(angles.every((a) => a >= LEAST_SLICE - 1e-9));
  }
});

test('the comparison lists this month first, then what only the month before had', () => {
  const look = { iconKey: 'others', color: '#111111' };
  const rows = compareRows({
    categories: [
      { ...look, name: 'Tea', amountMinor: 300, count: 1, sharePct: 75, prevMinor: 100, changePct: 200 },
      { ...look, name: 'Kites', amountMinor: 100, count: 1, sharePct: 25, prevMinor: null, changePct: null },
    ],
    dropped: [{ ...look, name: 'Maps', prevMinor: 50 }],
  });
  assert.deepEqual(rows.map((r) => [r.name, r.before, r.now, r.state]), [['Tea', 100, 300, 'both'], ['Kites', null, 100, 'new'], ['Maps', 50, null, 'gone']]);
});

test("a category's list holds only its own expenses", () => {
  const items = [{ date: '2031-02-01', note: 'a', category: 'Tea', amountMinor: 2 }, { date: '2031-02-01', note: 'b', category: 'Kites', amountMinor: 1 }];
  assert.deepEqual(itemsOf(items, 'Tea').map((i) => i.note), ['a']);
  assert.deepEqual(itemsOf(items, 'Maps'), []);
});

test("a habit's expenses are found by the words before the dash, newest first, without the fixed ones", () => {
  const item = (date, note, more = {}) => ({ date, note, category: 'Tea', amountMinor: 1, ...more });
  const items = [item('2031-02-03', 'Kites - Red'), item('2031-02-09', 'kites'), item('2031-02-05', 'Kites -'), item('2031-02-04', 'Kitesurf - Red'), item('2031-02-06', 'Kites - Club', { fixed: true })];
  assert.deepEqual(habitItems(items, 'Kites').map((i) => i.date), ['2031-02-09', '2031-02-05', '2031-02-03']);
  assert.deepEqual(['Kites - Red - Big', 'Kites', 'Kites -'].map(beyondHabit), ['Red - Big', 'Kites', 'Kites -']);
  assert.deepEqual(dayItems(items, '2031-02-06'), []);
  assert.deepEqual(dayItems(items, '2031-02-04').map((i) => i.note), ['Kitesurf - Red']);
});

test('the chart starts with the month before the first report, and keeps the newest', () => {
  const report = (month, prev) => ({ month, totalMinor: 10, fixedMinor: 4, prev });
  const bars = monthBars([report('2031-02', { month: '2031-01', totalMinor: 7, fixedMinor: 4 }), report('2031-03', null)]);
  assert.deepEqual(bars.map((b) => [b.id, b.report]), [['2031-01', false], ['2031-02', true], ['2031-03', true]]);
  assert.deepEqual(monthBars([report('2031-02', null), report('2031-03', null)], 1).map((b) => b.id), ['2031-03']);
});
