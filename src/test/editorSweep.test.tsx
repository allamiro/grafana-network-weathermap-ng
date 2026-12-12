// A sweep must never outlive its test (#621). When a test times out, Jest
// fails it and moves on, but it cannot stop the test's async work: a sweep
// would go on driving controls during the next test, and its cleanup() would
// unmount that test's render. Here the first test ends without waiting for
// its sweep part, as a timed-out test does.
import { ColorForm } from '../forms/ColorForm';
import { richMap, sweepInParts } from './editorSweep';

describe('a sweep whose test ends before it does (#621)', () => {
  const sweep = sweepInParts({ Form: ColorForm, initial: richMap }, 1);
  let leftover: Promise<unknown> | undefined;

  test('the test ends while its sweep is still running', () => {
    // Settled to a value here, so its rejection is never unhandled.
    leftover = sweep.run(1).then(
      (problems) => problems,
      (error: unknown) => error
    );
    expect(document.querySelectorAll('button').length).toBeGreaterThan(0);
  });

  test('the next test starts after that sweep has stopped and cleaned up', async () => {
    let outcome: unknown;
    void leftover!.then((settled) => (outcome = settled));
    await Promise.resolve();
    // It had already ended when this test started. It stopped part way, and
    // says so, rather than return the controls it drove so far...
    expect(outcome).toBeInstanceOf(Error);
    expect(String(outcome)).toMatch(/sweep stopped when its test ended, after \d+ of \d+ controls/);
    // ...so its part is not counted as finished.
    expect(() => sweep.totals()).toThrow('sweep part(s) 1 of 1 did not finish');
    // It left nothing behind: no form, no window.confirm mock, and no window
    // error listener. That listener calls preventDefault(), and while one is
    // registered jest-environment-jsdom stops reporting uncaught errors.
    expect(document.querySelectorAll('button, input')).toHaveLength(0);
    expect(jest.isMockFunction(window.confirm)).toBe(false);
    const probe = new ErrorEvent('error', { cancelable: true, message: 'editorSweep.test probe' });
    expect(window.dispatchEvent(probe)).toBe(true);
  });
});
