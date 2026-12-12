// The work behind a frame's time axis, on its arrays: whether a number column
// holds epoch-ms times (#364, #670, #707), and a newest-first column put in
// time order (#707). utils.ts keeps each result for one data update
// (TimeAxisMemo), so the timeline does not redo it on every read while it is
// scrubbed.

// Epoch milliseconds from 2001-09-09 to 2286-11-20: the range a number-typed
// time column's values fall in (#670).
const EPOCH_MS_MIN = 1e12;
const EPOCH_MS_MAX = 1e13;

/**
 * Whether a number column's values read as timestamps: at least two of them,
 * every one an integer number of epoch milliseconds, in order. Oldest first or
 * newest first (ORDER BY time DESC), repeats allowed (a long-format table
 * repeats each time once per series), but never both directions.
 */
export function readsAsEpochMs(values: ArrayLike<unknown>): boolean {
  let previous: number | undefined;
  let direction = 0;
  let samples = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null || v === undefined) {
      continue;
    }
    if (typeof v !== 'number' || !Number.isInteger(v) || v < EPOCH_MS_MIN || v > EPOCH_MS_MAX) {
      return false;
    }
    if (previous !== undefined && v !== previous) {
      const step = v > previous ? 1 : -1;
      if (direction !== 0 && step !== direction) {
        return false;
      }
      direction = step;
    }
    previous = v;
    samples++;
  }
  return samples >= 2;
}

/** Whether a time column runs newest first: its first time is later than its last. */
export function isNewestFirst(times: ArrayLike<number | null | undefined>): boolean {
  let first: number | undefined;
  let last: number | undefined;
  for (let i = 0; i < times.length && first === undefined; i++) {
    first = times[i] ?? undefined;
  }
  for (let i = times.length - 1; i >= 0 && last === undefined; i--) {
    last = times[i] ?? undefined;
  }
  return first !== undefined && last !== undefined && first > last;
}

/** A copy of an array, last element first. */
export function reversed<T>(values: readonly T[]): T[] {
  return [...values].reverse();
}
