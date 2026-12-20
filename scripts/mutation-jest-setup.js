/*
 * Run before each test file of a mutation run (stryker.config.mjs).
 *
 * Stryker notes which test runs each line, so that a mutant runs only the
 * tests that reach it. It names a test when the test starts and clears the
 * name when it ends. A test the config leaves out (LEFT_OUT) starts and is
 * skipped, and never ends, so its name stayed on: the next test file in the
 * same worker then loaded its modules under it. Code that only an import
 * runs, such as a table or a function's definition, was then taken as
 * reached by that test. The config skips such mutants (ignoreStatic), but
 * these were run and survived, because no test can undo what an import
 * already ran: 23 in compactLegend, once legendPlacement imported it. Each
 * file now starts with no test named.
 */
const context = globalThis[globalThis.__strykerGlobalNamespace__ ?? '__stryker__'];
if (context) {
  context.currentTestId = undefined;
}
