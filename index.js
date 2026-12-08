'use strict';

/**
 * kr-worktime-rules
 * Checks shift records against the working-hours rules of the Korean
 * Labor Standards Act (근로기준법). No dependencies.
 *
 * A shift looks like:
 *   { date: '2026-12-07', start: '09:00', end: '18:00',
 *     breaks: [{ start: '12:00', end: '13:00' }], holiday: false }
 * If end is earlier than or equal to start, the shift ends on the next day.
 */

const DAY = 24 * 60;
const DAILY_LIMIT = 8 * 60; // 제50조 2항
const WEEKLY_LIMIT = 40 * 60; // 제50조 1항
const WEEKLY_OVERTIME_LIMIT = 12 * 60; // 제53조 1항
const NIGHT_START = 22 * 60; // 제56조 3항: 22:00 ~ 06:00
const NIGHT_END = 6 * 60;

function toMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm));
  if (!m) throw new Error(`Invalid time "${hhmm}", expected HH:MM`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min !== 0)) throw new Error(`Invalid time "${hhmm}"`);
  return h * 60 + min;
}

function dayIndex(date) {
  const t = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(t)) throw new Error(`Invalid date "${date}", expected YYYY-MM-DD`);
  return Math.round(t / 86400000);
}

/** Absolute [from, to) interval in minutes for a start/end pair on a date. */
function interval(date, start, end) {
  const base = dayIndex(date) * DAY;
  const from = base + toMinutes(start);
  let to = base + toMinutes(end);
  if (to <= from) to += DAY;
  return [from, to];
}

function overlap(a, b) {
  return Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));
}

/** Work intervals of a shift with breaks removed. */
function workIntervals(shift) {
  const whole = interval(shift.date, shift.start, shift.end);
  const breaks = (shift.breaks || [])
    .map((b) => {
      let iv = interval(shift.date, b.start, b.end);
      // a break that starts after midnight of an overnight shift
      if (iv[0] < whole[0]) iv = [iv[0] + DAY, iv[1] + DAY];
      return [Math.max(iv[0], whole[0]), Math.min(iv[1], whole[1])];
    })
    .filter((iv) => iv[1] > iv[0])
    .sort((a, b) => a[0] - b[0]);
  const parts = [];
  let cursor = whole[0];
  for (const b of breaks) {
    if (b[0] > cursor) parts.push([cursor, b[0]]);
    cursor = Math.max(cursor, b[1]);
  }
  if (cursor < whole[1]) parts.push([cursor, whole[1]]);
  return { whole, parts };
}

/**
 * 제54조: at least 30 minutes of break for 4 hours of work,
 * at least 1 hour for 8 hours of work.
 */
function requiredBreakMinutes(workMinutes) {
  if (workMinutes >= 8 * 60) return 60;
  if (workMinutes >= 4 * 60) return 30;
  return 0;
}

/** Minutes of work that fall between 22:00 and 06:00. */
function nightMinutes(parts) {
  let total = 0;
  for (const p of parts) {
    const firstDay = Math.floor(p[0] / DAY) - 1;
    const lastDay = Math.floor(p[1] / DAY);
    for (let d = firstDay; d <= lastDay; d += 1) {
      total += overlap(p, [d * DAY + NIGHT_START, (d + 1) * DAY + NIGHT_END]);
    }
  }
  return total;
}

function analyzeShift(shift) {
  const { whole, parts } = workIntervals(shift);
  const workMinutes = parts.reduce((s, p) => s + (p[1] - p[0]), 0);
  const breakMinutes = whole[1] - whole[0] - workMinutes;
  const required = requiredBreakMinutes(workMinutes);
  return {
    date: shift.date,
    holiday: Boolean(shift.holiday),
    startAt: whole[0],
    endAt: whole[1],
    workMinutes,
    breakMinutes,
    requiredBreakMinutes: required,
    breakShortfallMinutes: Math.max(0, required - breakMinutes),
    nightMinutes: nightMinutes(parts),
    dailyExcessMinutes: Math.max(0, workMinutes - DAILY_LIMIT),
  };
}

/**
 * Overtime for a set of days: hours over 8 a day, plus hours over 40 a week
 * that were not already counted as daily overtime.
 */
function overtimeOf(days) {
  const total = days.reduce((s, d) => s + d.workMinutes, 0);
  const daily = days.reduce((s, d) => s + d.dailyExcessMinutes, 0);
  return daily + Math.max(0, total - daily - WEEKLY_LIMIT);
}

/**
 * Analyze one week (7 days, holidays included) of shifts.
 * options.minRestHours: required continuous rest between shifts, e.g. 11
 *   for 탄력적 근로시간제 over 3 months (제51조의2) or the 특례 industries (제59조).
 */
function analyzeWeek(shifts, options = {}) {
  const days = shifts.map(analyzeShift).sort((a, b) => a.startAt - b.startAt);
  const totalMinutes = days.reduce((s, d) => s + d.workMinutes, 0);
  const overtimeMinutes = overtimeOf(days);

  const workdays = days.filter((d) => !d.holiday);
  const holidays = days.filter((d) => d.holiday);
  const premium = {
    overtimeMinutes: overtimeOf(workdays), // 50%
    nightMinutes: days.reduce((s, d) => s + d.nightMinutes, 0), // 50%
    holidayUpTo8Minutes: holidays.reduce((s, d) => s + Math.min(d.workMinutes, DAILY_LIMIT), 0), // 50%
    holidayOver8Minutes: holidays.reduce((s, d) => s + d.dailyExcessMinutes, 0), // 100%
  };

  const violations = [];
  if (overtimeMinutes > WEEKLY_OVERTIME_LIMIT) {
    violations.push({
      rule: '제53조',
      message: `Weekly overtime ${overtimeMinutes / 60}h exceeds 12h (total ${totalMinutes / 60}h)`,
    });
  }
  for (const d of days) {
    if (d.breakShortfallMinutes > 0) {
      violations.push({
        rule: '제54조',
        date: d.date,
        message: `Break is ${d.breakShortfallMinutes} min short for ${d.workMinutes / 60}h of work`,
      });
    }
  }
  if (options.minRestHours) {
    for (const gap of restGaps(days)) {
      if (gap.restMinutes < options.minRestHours * 60) {
        violations.push({
          rule: 'rest',
          date: gap.nextDate,
          message: `Rest before ${gap.nextDate} is ${gap.restMinutes / 60}h, below ${options.minRestHours}h`,
        });
      }
    }
  }

  return { totalMinutes, overtimeMinutes, premium, days, violations };
}

function restGaps(days) {
  const gaps = [];
  for (let i = 1; i < days.length; i += 1) {
    gaps.push({
      prevDate: days[i - 1].date,
      nextDate: days[i].date,
      restMinutes: days[i].startAt - days[i - 1].endAt,
    });
  }
  return gaps;
}

module.exports = {
  analyzeShift,
  analyzeWeek,
  requiredBreakMinutes,
  restGaps,
  toMinutes,
};
