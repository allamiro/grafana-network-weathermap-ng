// force timezone to UTC to allow tests to work regardless of local timezone
// generally used by snapshots, but can affect specific tests
process.env.TZ = 'UTC';

module.exports = {
  // Jest configuration provided by Grafana scaffolding
  ...require('./.config/jest.config'),
  setupFiles: ['<rootDir>/jest-polyfills.js'],
  // canvasMockColors fixes how jest-canvas-mock reads #rgba colours, so it
  // must load after it (#623).
  setupFilesAfterEnv: ['<rootDir>/jest-setup.js', 'jest-canvas-mock', '<rootDir>/src/test/canvasMockColors.ts'],
  // Agent tooling. .claude/worktrees/ holds whole checkouts of the repo, whose
  // package.json and vendor/ packages collide in Jest's haste map.
  modulePathIgnorePatterns: ['<rootDir>/.claude/', '<rootDir>/.agents/'],
};
