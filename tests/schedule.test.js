import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayToShow, stepDay, weekday, weekOf } from '../src/lib/schedule.js';

const at = (iso) => Date.parse(iso);

test('the weekday is Malaysia’s, Monday first, whatever the browser’s zone', () => {
  // 2026-12-06 is a Sunday; Malaysia's Monday starts at 16:00 UTC.
  assert.equal(weekday(at('2026-12-06T15:59:59Z')), 6);
  assert.equal(weekday(at('2026-12-06T16:00:00Z')), 0);
  assert.equal(weekday(at('2026-12-04T09:00:00+08:00')), 4);
  assert.equal(weekday(at('2026-12-31T23:30:00+08:00')), 3);
});

test('today first; a picked day stays until Malaysia’s day turns, then today again', () => {
  const fri = at('2026-12-04T07:00:00+08:00');
  const first = dayToShow(null, fri);
  assert.deepEqual(first, { picked: 4, on: '2026-12-04' });
  const picked = { ...first, picked: 1 };
  assert.equal(dayToShow(picked, at('2026-12-04T23:59:00+08:00')), picked);
  assert.deepEqual(dayToShow(picked, at('2026-12-05T00:00:00+08:00')), { picked: 5, on: '2026-12-05' });
});

test('the week counts from 1 on the start’s Monday, Malaysia’s midnight deciding', () => {
  // A made-up start: Monday 2 Mar 2026, which begins at 16:00 UTC on Sunday 1 Mar.
  const start = '2026-03-02';
  assert.equal(weekOf(start, at('2026-03-01T15:59:59Z')), null);
  assert.equal(weekOf(start, at('2026-03-01T16:00:00Z')), 1);
  assert.equal(weekOf(start, at('2026-03-08T23:59:59+08:00')), 1);
  assert.equal(weekOf(start, at('2026-03-09T00:00:00+08:00')), 2);
  assert.equal(weekOf(start, at('2026-03-08T16:00:00Z')), 2);
  // Across the month's end and long after.
  assert.equal(weekOf(start, at('2026-03-30T08:00:00+08:00')), 5);
  assert.equal(weekOf(start, at('2027-03-01T08:00:00+08:00')), 53);
});

test('no start, no week', () => {
  assert.equal(weekOf(undefined, at('2026-03-09T08:00:00+08:00')), null);
  assert.equal(weekOf('', at('2026-03-09T08:00:00+08:00')), null);
});

test('← and → go round the week', () => {
  assert.equal(stepDay(0, -1), 6);
  assert.equal(stepDay(6, 1), 0);
  assert.equal(stepDay(3, 1), 4);
});
