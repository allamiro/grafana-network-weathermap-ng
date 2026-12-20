// Mutation testing (StrykerJS) for the label placement code: `npm run
// test:mutation`, and weekly in .github/workflows/mutation.yml. Stryker
// changes the code one small way at a time (a < for a <=, a dropped
// condition, a + for a -) and runs the tests against each change. A change no
// test notices is a "survivor": a way the placement code could break without
// a test failing. Label placement regressions kept coming back as a class, so
// each module's score is held: its job fails when it drops below its floor.
//
// Only the pure placement modules are mutated, and only their fast unit
// tests run against them. The panel tests that draw whole maps (labelOverlap,
// legendOverlap, the corpus) would run for every mutant and take hours; they
// still gate every pull request in the Test workflow.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// The modules mutated. Their tests are src/<module>.test.ts and any
// src/<module>.<topic>.test.ts beside it; a run takes those of them that
// import the mutated module, directly or through another one here (Stryker's
// jest runner asks Jest for the related tests).
const MODULES = [
  'labelClearance',
  'labelFloor',
  'labelGrowth',
  'legendPlacement',
  'tooltipPlacement',
  'compactLegend',
  'legendContent',
  'mapOnScreen',
];
// labelClearance and legendContent are mutated in parts, by line range, each
// a job of its own on CI, so that each takes under an hour with nothing
// cached. labelClearance has over 2,700 mutants, and its tests of whole
// seeded layouts reach most of them. legendContent's tests ran 10 to 20
// times slower under Stryker: its copy of the code checks for the active
// mutant at every step, wherever the code is mutated, and the loops of the
// grid legendContent draws the map into (gridOf) and of the lattice it
// searches (search) run hundreds of thousands of times a test. A part leaves
// the rest of the file as it is, so outside the part its tests run at full
// speed. Keep the parts end to end (the last runs to the end of the file),
// and split one again when its job nears an hour: its lines move as the file
// changes. A mutant that spans two parts runs in neither: today the whole of
// clearLabels, of its `look`, and of search, each emptied, which any test of
// a label or a legend that moves catches.
const PARTS = {
  labelClearance: ['1-1136', '1137-99999'],
  legendContent: ['1-186', '187-262', '263-299', '300-474', '475-99999'],
};
// What MUTATE can name: a module (the whole file) or a part of one,
// `legendContent-2` for its second.
const TARGETS = Object.fromEntries(
  MODULES.flatMap((m) => [
    [m, `src/${m}.ts`],
    ...(PARTS[m] ?? []).map((lines, i) => [`${m}-${i + 1}`, `src/${m}.ts:${lines}`]),
  ])
);
// MUTATE=labelFloor,labelGrowth mutates only those (CI runs one module or
// part a job).
const only = (process.env.MUTATE ?? '').split(',').filter(Boolean);
const unknown = only.filter((m) => !(m in TARGETS));
if (unknown.length > 0) {
  throw new Error(`MUTATE names no module or part in stryker.config.mjs: ${unknown.join(', ')}`);
}
const mutated = only.length > 0 ? only : MODULES;

// Each module's and part's floor: the run fails when its mutation score
// drops below it. Set 2 points under the score measured when it was set
// (CONTRIBUTING.md, "Mutation testing"): raise it when a change raises the
// score, and lower it only for survivors that change nothing anyone could
// see. CI runs one module or part at a time, so each is held to its own
// floor; a run of several is held to the lowest of theirs.
//
// A mutant whose tests run out of time counts as caught. Most of those left
// are loops turned round or never ending, or grids grown too large to finish.
// Measured December 2026 (v1.8.14), each module and part in a run of its own
// with nothing cached. Until then the tests ran twice (`projects`, below),
// which counted most survivors of labelClearance and legendContent as timed
// out: 84.96 and 99.53 on CI, with 1,301 and 487 timed out.
const FLOORS = {
  // Its survivors are spread through the file. What a pass gathers again
  // (#771) only the whole-map passes of labelClearance.reuse.test.ts reach,
  // and they don't run here.
  labelClearance: 62, // 64.78
  'labelClearance-1': 58, // 60.99 in CI on the 1.8.15 code, which added to this part
  'labelClearance-2': 64, // 66.16
  labelFloor: 91, // 93.51
  // Its survivors are in growLabels and growUpTo (which #761 rewrites),
  // nearestClearAlong and the box index.
  labelGrowth: 73, // 78.33 in CI on the 1.8.15 code, 73.4 without its 69 timeouts
  // Half of it measures the drawn legends and is a React hook (measureLegends,
  // useLegendSpots): the panel tests cover that half, and they don't run here.
  legendPlacement: 75, // 77.52
  // 97.39, its 3 survivors equivalent: the first place that shows all of the
  // tooltip (places.find) is also the one the fallback picks, the first that
  // shows the most of it, so a test can't tell `>=` from `>` there, or the
  // shortcut from no shortcut.
  tooltipPlacement: 95,
  compactLegend: 90, // 93.39
  // Half its survivors are in the later steps of the grid search (part 4):
  // the nearest spot in each direction, and the moves back toward the
  // legend's own spot, which the tests of whole layouts reach without
  // telling apart.
  legendContent: 72, // 74.19 over its parts
  'legendContent-1': 87, // 89.73
  'legendContent-2': 75, // 77.11
  'legendContent-3': 83, // 85.71
  'legendContent-4': 62, // 64.81
  'legendContent-5': 69, // 71.18
  mapOnScreen: 98, // 100
};

// The repo's own Jest project "unit" (jest.config.js), as one flat config:
// Stryker's jest runner puts its coverage environment on the top-level
// config, which a `projects` list would bypass. Stryker reads
// jest.config.js and lays this config over it, so its two projects are
// replaced with an empty list. `projects: undefined` was lost on the way to
// Stryker's test runner processes, and Jest then ran each test file once for
// each project: a mutant's tests took twice as long as in the first run,
// where Stryker allows 1.5 times as long, so every survivor whose tests took
// more than a few seconds was counted as timed out, and so as caught. On CI
// that was 487 of legendContent's 855 mutants, with none left surviving.
const { projects } = require('./jest.config.js');
const { displayName, testPathIgnorePatterns, ...unit } = projects.find((p) => p.displayName === 'unit');

// Tests left out here: Stryker runs a copy of the code that checks for the
// active mutant at every step, several times slower than the code itself.
// - A test that times the code would fail on every run.
// - The three largest seeded layouts of labelClearance.test.ts took 33 of
//   the file's 37 s against that copy, and would run for nearly every one of
//   its 1,900 mutants. Seeds 11 to 13 check the same rules on smaller maps.
// - So would the passes of labelClearance.reuse.test.ts, which check what a
//   pass gathers again on whole maps: 50 s together, against the copy over
//   5 minutes. Only its test of the grids runs here.
// All of them still run in `npm run test:ci`.
const LEFT_OUT = [
  'are searched in well under a frame or two',
  'no problem remains wherever a clear spot existed seed 14: ',
  'no problem remains wherever a clear spot existed seed 15: ',
  'no problem remains wherever a clear spot existed seed 16: ',
  'a pass that goes on from the one before gathers again only round what changed',
  'a pass that looks in another layout',
];
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  packageManager: 'npm',
  testRunner: 'jest',
  plugins: ['@stryker-mutator/jest-runner'],
  jest: {
    projectType: 'custom',
    configFile: 'jest.config.js',
    config: {
      ...unit,
      projects: [],
      testMatch: MODULES.flatMap((m) => [`<rootDir>/src/${m}.test.ts`, `<rootDir>/src/${m}.*.test.ts`]),
      // Every test but those (a mutant run names its own tests).
      testNamePattern: `^(?!.*(${LEFT_OUT.map(escape).join('|')}))`,
      // A test left out is skipped, and Stryker then went on counting what
      // the next test file loaded as run by it: see the file.
      setupFiles: [...unit.setupFiles, '<rootDir>/scripts/mutation-jest-setup.js'],
    },
  },
  // Each mutant runs only the tests that reached its code.
  coverageAnalysis: 'perTest',
  mutate: mutated.map((m) => TARGETS[m]),
  // Mutants in module-level constants (a lookup table, a list of names) run
  // only on import, so each would need every test file reloaded. Skipped.
  ignoreStatic: true,
  // The sandbox is a copy of the repo: leave out what these tests never read.
  ignorePatterns: [
    'website',
    'testing',
    'tests',
    'dist',
    'coverage',
    'reports',
    '.claude',
    '.agents',
    '.better-design',
    'playwright-report',
    'test-results',
  ],
  // The first run of every test, with coverage counted per test, is the
  // slowest part: several minutes on a CI runner.
  dryRunTimeoutMinutes: 30,
  reporters: ['clear-text', 'progress-append-only', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation/mutation.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  // Survivors are listed in the log too, without the list of every test.
  clearTextReporter: { reportTests: false },
  thresholds: { high: 90, low: 80, break: Math.min(...mutated.map((m) => FLOORS[m])) },
};
