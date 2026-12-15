import { dateTimeFormat, dateTimeForTimeZone } from '@grafana/data';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// The steps a time axis counts in. No step is more than 2.5 times the one
// before, so a range too crowded at one step still has a tick at the next.
const STEPS = [
  ...[1, 2, 5, 10, 20, 50, 100, 200, 500],
  ...[1, 2, 5, 10, 15, 30].map((n) => n * SECOND),
  ...[1, 2, 5, 10, 15, 30].map((n) => n * MINUTE),
  ...[1, 2, 3, 6, 12].map((n) => n * HOUR),
  ...[1, 2, 4, 7, 14, 28].map((n) => n * DAY),
];

export interface TimeTick {
  time: number;
  label: string;
}

/**
 * The ticks of the link tooltip graph's time axis (#450): at most `max` round
 * times inside the range, in the panel's time zone, at the finest step that
 * gives no more. An hour ending on the hour gets 00:00, 00:30 and 01:00, as
 * Grafana's own axis would. Each label says as much as its step needs:
 * milliseconds under a second, seconds under a minute, the date once the
 * range is a day or longer. A range with no length has no ticks.
 */
export function timeTicks(from: number, to: number, timeZone: string | undefined, max = 3): TimeTick[] {
  const span = to - from;
  if (!Number.isFinite(span) || span <= 0) {
    return [];
  }
  // Round times are round on the panel's clock, not in UTC: 05:30 zones too.
  const offset = dateTimeForTimeZone(timeZone, from).utcOffset() * MINUTE;
  let step = 0;
  let times: number[] = [];
  for (let i = 0; ; i++) {
    step = i < STEPS.length ? STEPS[i] : STEPS[STEPS.length - 1] * 2 ** (i - STEPS.length + 1);
    // More than max ticks whatever the range starts on: not worth listing.
    if (span / step >= max + 1) {
      continue;
    }
    times = [];
    for (let t = Math.ceil((from + offset) / step) * step - offset; t <= to; t += step) {
      times.push(t);
    }
    if (times.length <= max) {
      break;
    }
  }
  const format =
    step < SECOND
      ? 'HH:mm:ss.SSS'
      : step < MINUTE
        ? 'HH:mm:ss'
        : step >= DAY
          ? 'MM/DD'
          : span >= DAY
            ? 'MM/DD HH:mm'
            : 'HH:mm';
  return times.map((time) => ({ time, label: dateTimeFormat(time, { timeZone, format }) }));
}
