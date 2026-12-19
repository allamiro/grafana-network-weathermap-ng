---
name: weathermap-regression-tests
description: Fix a bug in the Network Weathermap panel together with regression tests that fail without the fix and also catch the same class of bug next time (Jest + React Testing Library with Grafana's real components). Use this whenever the user reports or asks to fix a bug in tooltips, link values, node status, query bindings, units/formatting, the timeline or the editor; asks for "regression tests", "tests so this can't come back" or "tests to detect similar issues"; or when a PR's tests need strengthening.
---

# Bug fixes with regression tests that hold

The bar for a fix here: a test that **fails on `main`**, passes with the fix, and pins the underlying rule the bug broke, not only the one symptom someone noticed. The #375/#377 tooltip bug is the model. The visible symptom was a missing graph, but the cause (a shared `field.state` written by Grafana internals) also broke node status, link values and the editor. An invariant test ("a hover never writes into `data.series`") caught it, plus two older bugs the symptom tests missed.

Never add `Co-Authored-By: Claude` or any AI attribution to commits or PR bodies.

## Setup and commands

```bash
npm ci && npx patch-package      # patch-package: npm may block the postinstall; brace-expansion must show ✔
npx jest src/WeathermapPanel.hover.test.tsx      # one file
npm run test:ci                                  # full suite, as CI runs it
npm run typecheck && npm run lint
npx prettier --check <files you changed>         # whole-tree check has pre-existing drift; only gate your files
```

`jest-environment-jsdom cannot be found` means `node_modules` isn't installed. Some existing suites print Grafana/React `act(...)` warnings. Don't let a new test add any. Run it on its own, keeping jest's exit status separate from the count:

```bash
OUT=$(mktemp); npx jest <file> >"$OUT" 2>&1; echo "jest exit: $?"
echo "act warnings: $(grep -c 'not wrapped in act' "$OUT" || true)"   # grep -c exits 1 on zero matches
```

If one appears, wrap the update in `act` or await it, because an unawaited update can make the assertion pass or fail by timing.

## 1. Reproduce before fixing

Write the failing test first, at the level the user sees the bug. Find the root cause before choosing the fix. If the cause can reach other features, list them and test those too. That's how #377 was found from #375.

## 2. Where tests live

| What | Where |
|---|---|
| Pure helpers in `src/utils.ts` (formatting, aggregation, query names) | `src/utils.test.ts` |
| One component (`LinkTooltipGraph`, `MapNode`, `ColorScale`) | `src/components/<Name>.test.tsx` |
| Panel behaviour (hover, tooltips, values, status, zoom, grid…) | `src/WeathermapPanel.<topic>.test.tsx`; add to the matching topic file before creating one |
| Browser-only behaviour (drag, real Grafana) | `tests/*.spec.ts` (Playwright, see CONTRIBUTING.md) |

When the bug could involve what Grafana does with the data (frames, field state, display names, formatting), render the **real** `WeathermapPanel` with Grafana's real `<TimeSeries>`. Several bugs lived inside Grafana's own code paths (`outerJoinDataFrames`, display-name caching), and a mock hides them. Mocking is right when the test is about *our* component's behaviour toward Grafana, e.g. `WeathermapPanel.hover.test.tsx` mocks `TimeSeries` with `jest.fn` to count chart renders (#365). Keep those mocks in their own file so they don't leak into real-component tests.

Use the existing harness rather than inventing one. `src/WeathermapPanel.tooltipState.test.tsx` has `panelProps(data, { build, out, inbound })` and `hoverAndLeave(linkIndex)`, and `src/testData.ts` has `getData`, `getData2` (two links), `getConnectedLinkData` and `theme`. Always pass maps through `handleVersionedStateUpdates(build(theme), theme)`. Useful handles:

- link: `screen.getAllByTestId('link')[i].firstChild`, then `fireEvent.mouseMove(el, { clientX: 100, clientY: 150 })` and `fireEvent.mouseLeave(el)`
- link graph rendered: `document.querySelector('canvas') !== null`
- node tooltip: hover `screen.getByText(node.label).closest('g')`, read `screen.getByTestId('weathermap-node-tooltip')`
- editor query names: `buildQueryOptions(data.series).map(o => o.value)`

## 3. Data shapes that expose bugs

Most bugs here only show for particular frame shapes. Test the shape from the report plus the risky neighbours:

- **Several frames with different names** (two datasources, or several named queries). Grafana prefixes display names with the frame name only when frame names differ, so code that recomputes names on a subset of frames drops the prefix (#375).
- **Wide frames with several value fields.** Bind to `fields[2]`, not `fields[1]`: the legacy-name pass (#331) recomputes `fields[1]` on each data change and hides corruption there.
- **Link A and Z bound to different series.** With one tooltip frame, Grafana caches `multipleFrames=false` and recomputes later, masking the bug.
- **Single datasource** as the control case that must keep working.
- **Number-typed epoch-ms time column** (Infinity/JSONata), #364.
- **Units:** `none`/no unit (no suffix), currency (prefix), `short` (scale word), suffixed (`bps`, `ms`, `percent`), #380.
- **Values:** negatives (#370), all-`null`/`NaN`/`Infinity` series (shown as `n/a`, #373), zero, missing series.

Assert exact rendered text where formatting is involved (`'1  b/s'`, `'Latency: 5'`). "Contains `1`" let `1 undefined` pass for months.

**Assert on DOM properties, not serialized HTML.** jsdom 26, which came with `jest-environment-jsdom` 30, serializes CSS differently from jsdom 20: `url("…")` instead of `url(…)`, and an unset background as `rgba(0, 0, 0, 0)` instead of `''`. Assertions on `innerHTML` substrings or exact computed-style strings broke on the upgrade. Read the property (`el.style.backgroundImage`) and normalize it (strip quotes, or accept `''`/`transparent`/`rgba(0, 0, 0, 0)`) so the test checks behaviour on any jsdom version.

**Pointer and touch input** (`src/components/useNodeDrag.ts` and its test are the model). Touch drag code must:

- record the `identifier` of the touch that started the drag (from `changedTouches` on `touchstart`);
- report moves only when that touch is in the `touchmove`'s `changedTouches`;
- end only when it appears in a `touchend`/`touchcancel`'s `changedTouches`;
- ignore further `touchstart`s while a drag runs;
- call `preventDefault()` on **every** `touchmove` during the drag, before filtering by identifier, so no finger scrolls or pinch-zooms the page.

Each of those needs a test that fails when the rule is broken. Real browsers give each finger a stable `identifier`. `changedTouches` lists the fingers that changed in an event and `touches` lists every finger on the screen, so fixtures must provide both. A one-finger test can't catch "followed the wrong finger" bugs: add a second finger that is `touches[0]`, moves, and lifts. `fireEvent.*` returns `false` when the default was prevented, which is how to assert that a touch drag doesn't scroll the page. React registers touch listeners as passive, so code that needs `preventDefault` must bind natively with `{ passive: false }`.

## 4. Prove the test, then prove the guard

Run the new tests against the unfixed code. **Commit the fix first.** Both this check and the mutation check below overwrite the fixed file and restore it from `HEAD`, so uncommitted work would be lost:

```bash
git diff --quiet HEAD -- src/path/Fixed.tsx || { echo "commit the fix first"; exit 1; }   # HEAD: staged-only changes count too
git fetch origin main                                    # origin/main may be stale; test against the current base
git checkout origin/main -- src/path/Fixed.tsx
npx jest <new test files>        # these must FAIL (a control case may pass, and say which)
git checkout HEAD -- src/path/Fixed.tsx
```

If the bug is one of a class ("something mutates shared state", "a formatter drops a part"), add or extend an **invariant** test that states the rule across several data shapes. The existing one is `describe('hovering never writes into data.series')` in `src/WeathermapPanel.tooltipState.test.tsx`. Extend its `shapes` table instead of writing a parallel test. An invariant needs:

- a baseline taken *after* legitimate work (the first render caches names, so snapshot after it);
- a guard against passing vacuously (it asserts the graph actually rendered on each hover);
- a snapshot of everything a bug could plausibly write (names/state, config, display processor, values).

Then mutation-test it: temporarily reintroduce one or two related bugs (e.g. drop `state: undefined` in `LinkTooltipGraph.tsx`, mutate `f.config` in place, retype the original time field), run, check the invariant fails, and restore with `git checkout HEAD -- <file>` (safe only because the fix is committed). Record the result.

Two mutation-check traps, both hit in practice:

- **Confirm the mutation actually changed the file.** A `sed` written against the source you remember silently does nothing once Prettier has reflowed the line, and then "the test still passes" looks like a test gap. Print a count after each mutation (`grep -c '<mutated text>' <file>` must be 1) or diff against a backup.
- **A mutation that survives may be a real gap.** When the guard was dropped from `useNodeDrag`, a second touch started a parallel drag, but the test only moved the first finger, so it couldn't notice. Make the test exercise the path the mutation opens (move and lift the second finger), then re-run the mutation.

**Every fix gets a mutation table, not just invariants.** For each guard or branch the fix adds, write one mutant that removes or inverts it (drop the check, flip a comparison, use the old constant), run the new tests, and record caught or survived. A survivor is either a missing test (write it, re-run) or a branch that does nothing (delete it). Put the table in the PR body:

| Mutant | Where | Result |
|---|---|---|
| drop the clamp on Label Offset | `src/labelPlacement.ts` | caught by `labelOffset.test.ts` (3 tests) |

## 4a. Layout and label placement changes

Label placement bugs come back as a class, so test the class, not the demo where it was seen. A readability problem found in a demo is fixed in the placement rules for every map, never by moving labels in that demo's JSON.

- **Seeded random maps.** Generate maps from a fixed seed (nodes, links, port labels, values, both widths 900 and 1440) and assert the rules on every one: no label on a node, no two labels overlapping, no label off the panel, port labels in order along their link, every value label on its own link. Print the seed in the failure message so a failure reproduces. `src/labelClearance.test.ts` and `src/WeathermapPanel.portLabelOrder.test.tsx` already use seeded maps; extend those before writing a new generator.
- **Differential against `main`.** For a change meant to move only some labels, lay out the same maps with the old code and the new code and assert everything outside the change is box-identical. Count the rest (moved, newly overlapping, newly clear) and pin the counts, so a later change can't quietly make it worse.
- **Saved maps as a corpus.** `npm run test:corpus` (the upgrade corpus, `src/test/upgradeCorpusSuite.tsx`) loads every saved map shape from v1.0.0 on and checks it renders, opens in the editor and exports unchanged; its baseline changes only when a change is meant to alter saved maps, and the PR says which and why.
- **Then the screenshots.** None of this replaces the before and after screenshots and DOM comparison in `weathermap-pr-review` section 2; the tests stop the bug coming back, the screenshots show it is fixed.

## 5. Comments, commits, PR

- Test comments explain *why* a fixture detail matters ("bound to `fields[2]` because…"), as the existing tests do. Skip comments that restate the code.
- One commit per PR on branches in this repo: the fix and its tests go in the same commit, in conventional style with the issue number (`fix: … (#375)`). Later changes are amended into it and force-pushed with lease (see `weathermap-pr-review`, section 7). A contributor's fork branch is left as it is; the squash merge makes it one commit. No AI trailers.
- PR body: root cause in a few sentences, then a table of each test with its result **on `main`** vs **with the fix**, then the mutation table, plus the full-suite count and lint/typecheck. For anything visible, the before and after screenshots too (`weathermap-pr-review` section 2). `Closes #N` for each issue fully fixed.

## Before reporting done

Show the evidence: the full-suite pass count, which new tests fail without the fix, and the mutation table (which mutants were caught, and what was done about any that survived). If a test passes on `main` too, say it's a control case or rework it. For a layout change, also the random-map and differential results.
