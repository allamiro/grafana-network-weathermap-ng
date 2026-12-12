// The console guard (jest-console-guard.js, #577) fails any test that logs a
// React act() warning or an unexpected console.error. These tests use the
// module the setup file loaded, and take what it caught so the test itself
// stays green.
const guard = require('../../jest-console-guard') as {
  classify: (message: string) => string | null;
  record: (args: unknown[]) => void;
  takeProblems: () => Array<{ kind: string; message: string; where: string }>;
  checkBeforeEach: () => void;
  checkAfterEach: () => void;
  checkAfterAll: () => void;
  lastTestName: () => string | null;
  CONSOLE_ERROR_ALLOW_LIST: Array<{ match: RegExp; reason: string }>;
};

const ACT_WARNING =
  'Warning: An update to TooltipPlugin inside a test was not wrapped in act(...).\n\n' +
  'When testing, code that causes React state updates should be wrapped into act(...)';

describe('console guard (#577)', () => {
  test('jest.config.js loads it for every test file, in every project', () => {
    const config = require('../../jest.config') as { projects: Array<{ setupFilesAfterEnv: string[] }> };
    expect(config.projects.length).toBeGreaterThan(0);
    config.projects.forEach((p) => expect(p.setupFilesAfterEnv).toContain('<rootDir>/jest-console-guard.js'));
  });

  // Each hook's check fails on a recorded problem, and passes when there is none.
  test.each([
    ['beforeEach', guard.checkBeforeEach],
    ['afterEach', guard.checkAfterEach],
    ['afterAll', guard.checkAfterAll],
  ])('the %s check fails the test on a recorded problem', (_hook, check) => {
    expect(() => check()).not.toThrow();
    guard.record(['something broke']);
    expect(() => check()).toThrow(/^1 unexpected console\.error call\(s\)[\s\S]*something broke/);
    // The failure took what it reported, so the next check passes again.
    expect(() => check()).not.toThrow();
  });

  // A fresh copy of the setup file, loaded with the hook functions stubbed,
  // shows what it registers. Each hook must fail on a recorded problem: a hook
  // left out, or one that swallows its check, lets errors pass unseen (an
  // error logged while a file's last test unmounts is caught only by afterAll).
  test('it registers each check as a hook that fails the test', () => {
    const hooks = ['beforeEach', 'afterEach', 'afterAll'] as const;
    const globals = globalThis as unknown as Record<string, unknown>;
    const saved = hooks.map((hook) => globals[hook]);
    const registered: Record<string, Array<() => void>> = { beforeEach: [], afterEach: [], afterAll: [] };
    const savedError = console.error;
    try {
      for (const hook of hooks) {
        globals[hook] = (fn: () => void) => registered[hook].push(fn);
      }
      let fresh: typeof guard | undefined;
      jest.isolateModules(() => {
        fresh = require('../../jest-console-guard');
      });
      for (const hook of hooks) {
        expect(registered[hook]).toHaveLength(1);
        const run = registered[hook][0];
        expect(() => run()).not.toThrow();
        fresh!.record([`a problem for the ${hook} hook`]);
        expect(() => run()).toThrow(new RegExp(`a problem for the ${hook} hook`));
      }
    } finally {
      hooks.forEach((hook, i) => (globals[hook] = saved[i]));
      console.error = savedError;
    }
  });

  // A spy left in place turns the guard off for the rest of the file. The
  // checks that run once every afterEach is done fail on one, and put the
  // guard back.
  test.each([
    ['beforeEach', guard.checkBeforeEach],
    ['afterAll', guard.checkAfterAll],
  ])('the %s check fails on a console.error spy that was never restored', (_hook, check) => {
    const guarded = console.error;
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => check()).toThrow(/^console\.error was still replaced by a spy or mock/);
      expect(console.error).toBe(guarded);
      expect(() => check()).not.toThrow();
    } finally {
      spy.mockRestore();
    }
  });

  describe('the checks run as hooks', () => {
    let first: string | undefined;
    test('a test', () => {
      first = expect.getState().currentTestName;
    });
    test('the afterEach check ran after the previous test', () => {
      expect(first).toBeDefined();
      expect(guard.lastTestName()).toBe(first);
    });
  });

  test('a React act() warning is always a problem', () => {
    expect(guard.classify(ACT_WARNING)).toBe('React act() warning');
    expect(guard.classify('Warning: The current testing environment is not configured to support act(...)')).toBe(
      'React act() warning'
    );
  });

  test('any other console.error is a problem unless allow-listed', () => {
    expect(guard.classify('Warning: Each child in a list should have a unique "key" prop.')).toBe('console.error');
    expect(guard.classify('something broke')).toBe('console.error');
  });

  // The list is empty today. The NodeForm Dashboard Link warning it used to
  // allow (#586) is fixed, so that warning now fails any test that logs it.
  test('the uncontrolled-to-controlled input warning is a problem in every form (#586)', () => {
    const warning =
      'Warning: A component is changing an uncontrolled input to be controlled. This is likely caused by ...\n' +
      '    at input\n    at Input (/repo/node_modules/@grafana/ui/src/components/Input/Input.tsx:38:5)';
    expect(guard.classify(`${warning}\n    at value (/repo/src/forms/NodeForm.tsx:46:28)`)).toBe('console.error');
    expect(guard.classify(`${warning}\n    at value (/repo/src/forms/LinkForm.tsx:46:28)`)).toBe('console.error');
  });

  test('an allow-list entry lets only its own message through, and never an act() warning', () => {
    guard.CONSOLE_ERROR_ALLOW_LIST.push({ match: /allowed by this test/, reason: 'a test-only entry' });
    try {
      expect(guard.classify('Warning: allowed by this test')).toBeNull();
      expect(guard.classify('Warning: something else')).toBe('console.error');
      expect(guard.classify(`${ACT_WARNING}\nallowed by this test`)).toBe('React act() warning');
    } finally {
      guard.CONSOLE_ERROR_ALLOW_LIST.pop();
    }
  });

  test('every allow-list entry gives a reason', () => {
    for (const entry of guard.CONSOLE_ERROR_ALLOW_LIST) {
      expect(entry.match).toBeInstanceOf(RegExp);
      expect(entry.reason.trim().length).toBeGreaterThan(10);
    }
  });

  test('a console.error logged in a test is caught, with where it came from', () => {
    console.error('guard self-test: an unexpected error (expected in this output)');
    const caught = guard.takeProblems();
    expect(caught).toHaveLength(1);
    expect(caught[0].kind).toBe('console.error');
    expect(caught[0].where).toContain('consoleGuard.test.ts');
  });

  test('an act() warning is caught with its formatted message', () => {
    // Recorded directly rather than logged, so a grep of the test:ci output
    // for act() warnings stays clean.
    guard.record(['Warning: An update to %s inside a test was not wrapped in act(...).', 'TooltipPlugin']);
    const caught = guard.takeProblems();
    expect(caught.map((p) => p.kind)).toEqual(['React act() warning']);
    expect(caught[0].message).toContain('An update to TooltipPlugin inside a test');
  });

  test('an error the test expects stays under its own spy', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      console.error('expected by this test');
      expect(spy).toHaveBeenCalledWith('expected by this test');
    } finally {
      spy.mockRestore();
    }
    expect(guard.takeProblems()).toEqual([]);
  });
});
