// force timezone to UTC to allow tests to work regardless of local timezone
// generally used by snapshots, but can affect specific tests
process.env.TZ = 'UTC';

module.exports = {
  // Jest configuration provided by Grafana scaffolding
  ...require('./.config/jest.config'),
  setupFiles: ['<rootDir>/jest-polyfills.js'],
  setupFilesAfterEnv: ['<rootDir>/jest-setup.js', 'jest-canvas-mock', '<rootDir>/jest-console-guard.js'],
  // Always the default reporter (#577). With no reporters set, Jest 30 picks
  // its "agent" reporter whenever an AI agent's env var is set (CLAUDECODE,
  // AI_AGENT, CODEX_SANDBOX, ...), and that reporter prints nothing for a test
  // file that passes, console output included. One file alone still showed it,
  // because Jest then runs verbose and logs straight to the terminal.
  reporters: ['default'],
  // Agent tooling. .claude/worktrees/ holds whole checkouts of the repo, whose
  // package.json and vendor/ packages collide in Jest's haste map.
  modulePathIgnorePatterns: ['<rootDir>/.claude/', '<rootDir>/.agents/'],
};
