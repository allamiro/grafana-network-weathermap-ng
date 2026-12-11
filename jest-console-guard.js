// Fails a test that logs a React act() warning or an unexpected console.error
// (#577). Both used to scroll past unseen: a passing test's console output is
// easy to miss, and under an AI agent Jest's agent reporter dropped it.
//
// - Any React act() warning fails the test. There is no allow-list for
//   these: wrap the update in act(), or await what schedules it.
// - Any other console.error fails the test unless an entry in
//   CONSOLE_ERROR_ALLOW_LIST below matches it.
// - A test that expects an error can still spy on console.error with its own
//   mockImplementation. That replaces this guard for as long as the spy
//   lives, so the test owns those errors.
//
// The check runs after each test. An error logged after that check (by a
// later afterEach, such as Testing Library's unmount) fails the next test in
// the file, or the file's afterAll, and the message names the test it
// followed. A console.error spy a test never restores would turn the guard off
// for the rest of the file, so that fails the next test, or the afterAll, too.
const { format } = require('util');

// console.error messages a test may log without failing. Keep this short:
// every entry needs a reason, and fixing the cause beats adding an entry. An
// entry matches on the formatted message, which includes React's component
// stack, so it can be scoped to one component. An entry looks like
//   { match: /changing an uncontrolled input[\s\S]*NodeForm\.tsx/, reason: '...' }
const CONSOLE_ERROR_ALLOW_LIST = [];

const ACT_WARNING =
  /not wrapped in act\(|not configured to support act\(|overlapping act\(\) calls|suspended inside an `act` scope/;

let problems = [];
let lastTest = null;

const classify = (message) => {
  if (ACT_WARNING.test(message)) {
    return 'React act() warning';
  }
  if (CONSOLE_ERROR_ALLOW_LIST.some((entry) => entry.match.test(message))) {
    return null;
  }
  return 'console.error';
};

// Records one console.error call if it is a problem. `where` is the call site,
// minus the guard's own frames and node_modules.
const record = (args) => {
  const message = format(...args);
  const kind = classify(message);
  if (kind) {
    const where = (new Error().stack || '')
      .split('\n')
      .slice(3)
      .filter((line) => !/\/node_modules\/|\(<anonymous>\)|\(node:/.test(line))
      .slice(0, 3)
      .join('\n');
    problems.push({ kind, message, where });
  }
};

const originalError = console.error;
const guardedConsoleError = function (...args) {
  record(args);
  return originalError.apply(this, args);
};
console.error = guardedConsoleError;

// Returns and clears what the guard has caught. The guard's own tests use it.
const takeProblems = () => {
  const taken = problems;
  problems = [];
  return taken;
};

const fail = (when) => {
  const caught = takeProblems();
  if (caught.length === 0) {
    return;
  }
  const details = caught
    .map(({ kind, message, where }, i) => `${i + 1}. ${kind}:\n${message}${where ? `\nlogged ${where.trim()}` : ''}`)
    .join('\n\n');
  const error = new Error(
    `${caught.length} unexpected console.error call(s) ${when} (jest-console-guard.js, #577).\n` +
      'Fix the cause; act() warnings mean an update ran outside act(). ' +
      'A console.error that is expected belongs in CONSOLE_ERROR_ALLOW_LIST with a reason, ' +
      `or under a console.error spy in the test.\n\n${details}`
  );
  // Point the failure's code frame at the first call site, not at this file.
  const where = caught.find((problem) => problem.where)?.where;
  if (where) {
    error.stack = `Error: ${error.message}\n${where}`;
  }
  throw error;
};

// Fails if console.error is not the guard's own function: a spy or mock is
// still in place, and while it is, the guard sees nothing. It runs before each
// test and after the file, where every afterEach has had its chance to restore
// a spy, so restoring one in a top-level afterEach is fine. It puts the guard
// back, so the rest of the file is checked again.
const checkSpyRestored = (when) => {
  if (console.error === guardedConsoleError) {
    return;
  }
  console.error = guardedConsoleError;
  throw new Error(
    `console.error was still replaced by a spy or mock ${when} (jest-console-guard.js, #577). ` +
      'While it is, this guard sees no console.error at all. ' +
      'Restore the spy in a finally block, or in an afterEach of the describe that sets it up.'
  );
};

// The checks the hooks run. The guard's own tests call them directly, to prove
// each one fails on what was recorded.
const checkBeforeEach = () => {
  const when = lastTest ? `after "${lastTest}" finished` : 'before the first test';
  checkSpyRestored(when);
  fail(when);
};
const checkAfterEach = () => {
  lastTest = expect.getState().currentTestName;
  fail('during this test');
};
const checkAfterAll = () => {
  const when = lastTest ? `after "${lastTest}" finished` : 'while loading the file';
  checkSpyRestored(when);
  fail(when);
};

beforeEach(checkBeforeEach);
afterEach(checkAfterEach);
afterAll(checkAfterAll);

// The name of the last test the afterEach check ran after.
const lastTestName = () => lastTest;

module.exports = {
  classify,
  record,
  takeProblems,
  checkBeforeEach,
  checkAfterEach,
  checkAfterAll,
  lastTestName,
  CONSOLE_ERROR_ALLOW_LIST,
};
