# Contributing

Thank you for your interest in contributing to the Network Weathermap plugin.

## Prerequisites

- Node.js 22 (22.22.2 or later) or 24 (24.15 or later); Node 25+ isn't supported yet (`.nvmrc` pins 24; the E2E toolchain caps at 24). Node 20 is end-of-life, and the lint and build tooling (eslint-plugin-jsdoc 65, webpack-cli 7) require these versions.
- npm 9+
- Docker (for the local Grafana environment)

## Setup

```bash
git clone https://github.com/allamiro/grafana-network-weathermap-ng.git
cd grafana-network-weathermap-ng
npm install --legacy-peer-deps
```

## Development

```bash
# Start webpack in watch mode
npm run dev

# In a separate terminal, start Grafana with the plugin loaded
npm run server
```

Grafana will be available at `http://localhost:3000` (admin / admin).

## Commands

| Command                                  | Description                                                                                                    |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                            | Start webpack in watch mode                                                                                    |
| `npm run build`                          | Production build                                                                                               |
| `npm run test:ci`                        | Run unit tests                                                                                                 |
| `npm run test:corpus`                    | Run the upgrade corpus: every saved map from every release must load as the last release loaded it (see below) |
| `npm run upgrade-corpus:record -- <tag>` | Re-record the upgrade corpus baseline from a release                                                           |
| `npm run test:mutation`                  | Mutation-test the label placement code; `MUTATE=<module>` runs one module (see below)                          |
| `npm run e2e`                            | Run Playwright E2E tests (`GRAFANA_URL` targets any instance)                                                  |
| `npm run e2e:local`                      | E2E against the anonymous-admin `testing/` stack on :3101                                                      |
| `npm run lint`                           | ESLint check                                                                                                   |
| `npm run typecheck`                      | TypeScript type check                                                                                          |

## Docker environments

There are two Compose environments with different jobs:

**Dev server** (repo root — what `npm run server` runs):

```bash
docker compose up --build
```

Grafana at `http://localhost:3000` (admin / admin) with `dist/` mounted as the plugin and the `provisioning/` directory applied. Pair it with `npm run dev` for watch-mode rebuilds.

**Demo & E2E playground** (`testing/`):

```bash
cd testing && docker compose up --build
```

Grafana at `http://localhost:3101` (anonymous admin, login form disabled) with the plugin pre-loaded, a Prometheus datasource, a simulated-WAN exporter, and every demo dashboard provisioned — WAN utilization, incident replay, rack boards, the world-map backbone. This is the stack the Use Cases guide, the Grafana review instructions, and `npm run e2e:local` target. Pin a Grafana version with `GRAFANA_VERSION=11.0.0 docker compose up --build`.

### Running E2E locally

```bash
npx playwright install chromium firefox webkit   # once
cd testing && docker compose up -d      # Grafana on :3101
npm run e2e:local                        # seeds anonymous auth, runs the suite in all three browsers
# or against any instance with password auth:
GRAFANA_URL=http://localhost:3000 npm run e2e
# one browser only:
GRAFANA_URL=http://localhost:3000 npm run e2e -- --project=webkit
```

The suite runs in Chromium, Firefox and WebKit (Safari's engine), one Playwright project each. `PW_CHANNEL=chrome` reuses your system Chrome for the Chromium project instead of downloading Playwright's bundled browser. In CI, the E2E workflow runs weekly, on demand, and on PRs touching `src/**`, the build config (`.config/**`), `tsconfig.json`, `package.json`/`package-lock.json`, `patches/**`, `vendor/**`, `tests/**` or the Playwright config.

## Upgrade corpus

`src/test/upgrade-corpus/` holds saved maps from every release (demo dashboards and fixtures of every tag, the original knightss27 plugin's maps, panel JSON from issues, and hand-made edge cases), with `manifest.json` saying where each comes from. `npm run test:corpus` renders every one with the real panel and compares it with `baseline.json`, what the last release did with it: rendering in both themes, tooltips, the timeline, what is written back on load, the editor, Export JSON and a save/reload round trip. It is a jest project of its own (`corpus`), kept out of `npm run test:ci` because it adds about 1,900 tests; the Test workflow runs both.

A difference is either a bug, or an intended change: list it in `CHANGES` in `src/test/upgradeCorpusSuite.tsx` with the PR that makes it. Known bugs are listed in `KNOWN_BUGS` with their issue. A listed entry that stops applying fails, so remove it when the bug is fixed. When a release ships, re-record the baseline from its tag in a commit of its own and drop the `CHANGES` entries it made: `npm run upgrade-corpus:record -- vX.Y.Z`.

## Mutation testing

`npm run test:mutation` runs [StrykerJS](https://stryker-mutator.io/) on the label placement modules listed in `stryker.config.mjs`: label clearance and growth, the label size floor, the legends, the tooltip and the on-screen check. Stryker changes the code one small way at a time, such as a `<` for a `<=` or a dropped condition, and runs the module's unit tests against each change. A change that no test notices is a survivor: a way the placement code could break without a test failing. Only the unit tests of these modules run against it (`src/<module>.test.ts` and `src/<module>.*.test.ts`, those that import the mutated module), not the panel tests, so a test that should catch a survivor goes in one of those files.

Run one module at a time: `MUTATE=labelFloor npm run test:mutation` (or a comma-separated list). labelClearance and legendContent run in parts, each a range of the file's lines (`PARTS` in `stryker.config.mjs`): `MUTATE=legendContent-2` runs the second part of legendContent. Each part takes under 20 minutes on an M-series Mac, where legendContent as a whole, in one run, takes hours: Stryker slows down the code it mutates, and its grid search runs hundreds of thousands of times a test. `reports/mutation/mutation.html` shows each survivor in the source, with the change that survived.

Each mutant runs every test that reaches its code, so a slow test there costs its time once for every mutant it reaches. In a test of many random layouts, work out the expected answer once, not again for every spot it checks.

The Mutation workflow runs each module, and each part, as a job of its own: weekly in full, and on pull requests that touch these modules. A pull request re-tests only the mutants its change affects, starting from the results of the last run on `main`. With nothing cached, as in the weekly run, each job takes under an hour on a 4-core runner, and one that runs for 90 minutes is stopped: when a job nears an hour, split its module into parts, or a part into two, with a floor for each. A job fails when its score drops below its floor in `FLOORS` in `stryker.config.mjs`, set 2 points under its measured score (the comment there says how). When it fails, download the job's report and add a test that catches the survivor. A survivor that changes nothing anyone could see (an equivalent mutant, such as a `>` for a `>=` where the two values can never be equal) needs no test: lower the floor in the same pull request and say why. When a change raises a module's score, raise its floor with it.

## Submitting changes

1. Open an issue first to discuss significant changes
2. Fork the repo and create a branch from `main`
3. Make your changes and add tests where applicable
4. Ensure `npm run test:ci`, `npm run test:corpus` and `npm run typecheck` pass
5. Open a pull request referencing the issue number

Pull requests are squash-merged, so each one lands on `main` as a single commit titled after the PR. If you work from a fork, you don't need to squash your branch. Branches in this repository are kept at one commit: review fixes are amended in and force-pushed with lease.

`npm run test:ci` prints every test file's console output, and fails a test that logs a React `act()` warning or a `console.error` it doesn't expect (`jest-console-guard.js`). Wrap the update in `act()` or await what schedules it. A test that expects an error spies on `console.error` itself and restores the spy before it ends: a spy left in place fails the next test.

Test fixtures go in a `test/`, `tests/`, `__tests__/` or `__mocks__/` folder, or in a file named `*.test.*`, `*.spec.*` or `*.jest.*`: the build leaves those out of the plugin. After `npm run build`, `node scripts/verify-dist.js` checks the plugin's files, as CI does, and fails if `dist/` holds any of them.

## Releasing

Releases are **tag-driven**: pushing a tag `vX.Y.Z` triggers
[`release.yml`](.github/workflows/release.yml), which builds, signs, generates a
provenance attestation, and publishes a GitHub release. The workflow verifies
that the tag matches the `version` in `package.json`, so the two must stay in
sync. We ship each release via a `release/vX.Y.Z` PR that is reviewed and merged
before tagging.

Use the helper script (`scripts/release.sh`, also `npm run release`):

```bash
# 1. Prepare: branch off origin/main, bump package.json, edit CHANGELOG, push.
scripts/release.sh prepare 1.5.3        # or: npm run release -- prepare 1.5.3

# 2. Open the release PR, let CI pass, and squash-merge it into main.

# 3. Tag: verify main is on the new version, then push the tag to publish.
scripts/release.sh tag 1.5.3            # or: npm run release -- tag 1.5.3
```

### What goes in a release

Releases are small and ship on a cutoff. A release takes what is reviewed and green when it is cut. Anything not ready moves to the next release instead of holding this one, so one slow item never delays the fixes around it. Bugs found along the way are tracked as to-dos on one tracking issue per release cycle, and feature ideas as to-dos on #557, rather than as an issue each.

### What CI checks before a release

Problems should fail in CI, not in review or in the Grafana catalog check after submission. Besides lint, typecheck, the unit tests, the upgrade corpus, the build, the Grafana API checks, CodeQL and E2E, these run:

| Check                                 | Catches                                                                           | Runs                                                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `npm audit`                           | npm advisories the catalog check reads from the lockfile                          | release gate; pull requests that touch `package.json` or the lockfile; weekly                         |
| `scripts/plugin-validator.sh`         | anything Grafana's plugin validator, which the catalog runs, warns or errors on   | pull requests that touch `package.json` (every release PR); on the signed zip in the release workflow |
| `src/labelOverlap.test.tsx`           | a new label overlap, or a label cut off at the map edge, on any saved or demo map | every pull request (`npm run test:ci`)                                                                |
| `src/WeathermapPanel.memory.test.tsx` | a panel that keeps earlier data updates in memory                                 | every pull request (`npm run test:ci`)                                                                |
| `npm run test:mutation`               | a change to the label placement code that no unit test notices                    | weekly; pull requests that touch the label placement modules (Mutation workflow)                      |

The label-overlap check keeps a baseline of overlaps that saved maps already have. It fails on a new one, and also when a recorded one disappears, so fix the baseline in the same change. Run the release-gate checks locally before tagging; each script explains its output.

### Release checklist

- [ ] All feature/fix PRs for the release are merged into `main`
- [ ] Pick a version per [semver](https://semver.org/): new feature → minor, bug/chore → patch
- [ ] `scripts/release.sh prepare <version>` — bumps `package.json` and opens `CHANGELOG.md`
- [ ] CHANGELOG entry added at the top with the correct date and issue/PR links
- [ ] Open the `release/vX.Y.Z` PR; confirm CI is green, including the dependency audit and the plugin validator
- [ ] Squash-merge the release PR into `main`
- [ ] `scripts/release.sh tag <version>` — pushes `vX.Y.Z`
- [ ] Confirm the release workflow succeeds and the GitHub release + `.zip` asset are published

## Reporting bugs

Use the [bug report template](https://github.com/allamiro/grafana-network-weathermap-ng/issues/new?template=bug_report.yml).

## License

By contributing you agree that your contributions will be licensed under the Apache-2.0 license.
