// force timezone to UTC to allow tests to work regardless of local timezone
// generally used by snapshots, but can affect specific tests
process.env.TZ = 'UTC';

const base = {
  // Jest configuration provided by Grafana scaffolding
  ...require('./.config/jest.config'),
  setupFiles: ['<rootDir>/jest-polyfills.js'],
  // canvasMockColors fixes how jest-canvas-mock reads #rgba colours, so it
  // must load after it (#623).
  setupFilesAfterEnv: [
    '<rootDir>/jest-setup.js',
    'jest-canvas-mock',
    '<rootDir>/src/test/canvasMockColors.ts',
    '<rootDir>/jest-console-guard.js',
  ],
  // Agent tooling. .claude/worktrees/ holds whole checkouts of the repo, whose
  // package.json and vendor/ packages collide in Jest's haste map. So does
  // the copy mutation testing works in (.stryker-tmp/, stryker.config.mjs)
  // while it runs, or after a run that was stopped.
  modulePathIgnorePatterns: ['<rootDir>/.claude/', '<rootDir>/.agents/', '<rootDir>/.stryker-tmp/'],
};

// The upgrade corpus (#559, src/test/upgradeCorpusSuite.tsx) renders every
// saved map in src/test/upgrade-corpus many times over: about 1,900 tests.
// It is a project of its own, so `npm run test:ci` (project "unit") stays
// quick and `npm run test:corpus` runs it; CI runs both in the Test job.
// Every src/upgradeCorpus.*.test.tsx is in it, the checks beside the numbered
// parts too: they draw the corpus maps again.
const CORPUS = 'src/upgradeCorpus\\..+\\.test\\.tsx$';

module.exports = {
  // Always the default reporter (#577). With no reporters set, Jest 30 picks
  // its "agent" reporter whenever an AI agent's env var is set (CLAUDECODE,
  // AI_AGENT, CODEX_SANDBOX, ...), and that reporter prints nothing for a test
  // file that passes, console output included. One file alone still showed it,
  // because Jest then runs verbose and logs straight to the terminal. Jest
  // reads reporters from the root config only, not from a project.
  reporters: ['default'],
  projects: [
    { ...base, displayName: 'unit', testPathIgnorePatterns: ['/node_modules/', CORPUS] },
    { ...base, displayName: 'corpus', testMatch: ['<rootDir>/src/upgradeCorpus.*.test.tsx'] },
  ],
};
