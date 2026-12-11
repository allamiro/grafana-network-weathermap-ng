// force timezone to UTC to allow tests to work regardless of local timezone
// generally used by snapshots, but can affect specific tests
process.env.TZ = 'UTC';

const base = {
  // Jest configuration provided by Grafana scaffolding
  ...require('./.config/jest.config'),
  setupFiles: ['<rootDir>/jest-polyfills.js'],
  setupFilesAfterEnv: ['<rootDir>/jest-setup.js', 'jest-canvas-mock'],
  // Agent tooling. .claude/worktrees/ holds whole checkouts of the repo, whose
  // package.json and vendor/ packages collide in Jest's haste map.
  modulePathIgnorePatterns: ['<rootDir>/.claude/', '<rootDir>/.agents/'],
};

// The upgrade corpus (#559, src/test/upgradeCorpusSuite.tsx) renders every
// saved map in src/test/upgrade-corpus many times over: about 1,900 tests,
// longer than all the other tests together. It is a project of its own, so
// `npm run test:ci` (project "unit") stays quick and `npm run test:corpus`
// runs it; CI runs both in the Test job.
const CORPUS = 'src/upgradeCorpus\\.[0-9]+\\.test\\.tsx$';

module.exports = {
  projects: [
    { ...base, displayName: 'unit', testPathIgnorePatterns: ['/node_modules/', CORPUS] },
    { ...base, displayName: 'corpus', testMatch: ['<rootDir>/src/upgradeCorpus.*.test.tsx'] },
  ],
};
