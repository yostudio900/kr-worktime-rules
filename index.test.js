'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeShift, analyzeWeek, requiredBreakMinutes } = require('./index');

const lunch = [{ start: '12:00', end: '13:00' }];
const weekday = (date, end = '18:00') => ({ date, start: '09:00', end, breaks: lunch });

test('required break follows 제54조', () => {
  assert.equal(requiredBreakMinutes(3 * 60 + 59), 0);
  assert.equal(requiredBreakMinutes(4 * 60), 30);
  assert.equal(requiredBreakMinutes(8 * 60), 60);
});

test('a standard 9 to 6 day is 8 hours with no issues', () => {
  const d = analyzeShift(weekday('2026-12-07'));
  assert.equal(d.workMinutes, 480);
  assert.equal(d.breakShortfallMinutes, 0);
  assert.equal(d.nightMinutes, 0);
});

test('overnight shift counts night work across midnight', () => {
  const d = analyzeShift({ date: '2026-12-07', start: '20:00', end: '05:00', breaks: [{ start: '00:00', end: '01:00' }] });
  assert.equal(d.workMinutes, 8 * 60);
  assert.equal(d.nightMinutes, 6 * 60); // 22-24 and 01-05
});

test('five 8h days are 40h with no overtime', () => {
  const w = analyzeWeek(['07', '08', '09', '10', '11'].map((d) => weekday(`2026-12-${d}`)));
  assert.equal(w.totalMinutes, 40 * 60);
  assert.equal(w.overtimeMinutes, 0);
  assert.deepEqual(w.violations, []);
});

test('more than 12h of weekly overtime is flagged under 제53조', () => {
  const w = analyzeWeek(['07', '08', '09', '10', '11'].map((d) => weekday(`2026-12-${d}`, '21:00')));
  assert.equal(w.overtimeMinutes, 15 * 60);
  assert.ok(w.violations.some((v) => v.rule === '제53조'));
});

test('holiday work counts toward the limit but gets holiday premium', () => {
  const shifts = ['07', '08', '09', '10', '11'].map((d) => weekday(`2026-12-${d}`));
  shifts.push({ date: '2026-12-12', start: '09:00', end: '20:00', breaks: lunch, holiday: true });
  const w = analyzeWeek(shifts);
  assert.equal(w.overtimeMinutes, 10 * 60);
  assert.equal(w.premium.overtimeMinutes, 0);
  assert.equal(w.premium.holidayUpTo8Minutes, 8 * 60);
  assert.equal(w.premium.holidayOver8Minutes, 2 * 60);
});

test('short break is flagged', () => {
  const w = analyzeWeek([{ date: '2026-12-07', start: '09:00', end: '18:30', breaks: [{ start: '12:00', end: '12:30' }] }]);
  assert.ok(w.violations.some((v) => v.rule === '제54조'));
});

test('rest under 11h between shifts is flagged when requested', () => {
  const w = analyzeWeek(
    [
      { date: '2026-12-07', start: '09:00', end: '23:00', breaks: [{ start: '12:00', end: '13:00' }, { start: '18:00', end: '19:00' }] },
      weekday('2026-12-08'),
    ],
    { minRestHours: 11 },
  );
  assert.ok(w.violations.some((v) => v.rule === 'rest' && v.date === '2026-12-08'));
});
