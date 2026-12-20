#!/usr/bin/env node
/*
 * The mutation score of each mutated file, as a Markdown table, from the
 * report `npm run test:mutation` writes (reports/mutation/mutation.json).
 * The Mutation workflow appends it to the job summary; run locally, it
 * prints it.
 *
 *   node scripts/mutation-summary.js [report.json] >> "$GITHUB_STEP_SUMMARY"
 *
 * The score is Stryker's: killed and timed-out mutants over every mutant
 * that ran or had no test reach it. Mutants that don't compile and the
 * static ones the config skips are left out of it.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const file = process.argv[2] ?? path.join(ROOT, 'reports', 'mutation', 'mutation.json');
if (!fs.existsSync(file)) {
  console.log(`No mutation report at ${path.relative(ROOT, file)}: Stryker did not get as far as writing one.`);
  process.exit(0);
}
const report = JSON.parse(fs.readFileSync(file, 'utf8'));

const COLUMNS = ['Killed', 'Timeout', 'Survived', 'NoCoverage', 'Ignored', 'CompileError', 'RuntimeError'];
const tally = (mutants) => {
  const counts = Object.fromEntries(COLUMNS.map((c) => [c, 0]));
  for (const m of mutants) {
    counts[m.status] = (counts[m.status] ?? 0) + 1;
  }
  const detected = counts.Killed + counts.Timeout;
  const valid = detected + counts.Survived + counts.NoCoverage;
  return { counts, score: valid > 0 ? (100 * detected) / valid : NaN };
};
const pct = (n) => (Number.isNaN(n) ? 'n/a' : n.toFixed(2));
const row = (name, { counts, score }) =>
  `| ${name} | ${pct(score)} | ${counts.Killed} | ${counts.Timeout} | ${counts.Survived} | ${counts.NoCoverage} | ${
    counts.Ignored
  } | ${counts.CompileError + counts.RuntimeError} |`;

const files = Object.entries(report.files).sort(([a], [b]) => a.localeCompare(b));
const all = tally(files.flatMap(([, f]) => f.mutants));
const { high, low, break: breakAt } = report.thresholds ?? {};

// A part of a module (PARTS in stryker.config.mjs) is a line range of it.
const parts = (report.config?.mutate ?? []).filter((m) => /:\d/.test(m));

const lines = [
  '## Mutation score: label placement' + parts.map((m) => `, \`${m}\``).join(''),
  '',
  `**${pct(all.score)}%** of mutants detected` +
    (typeof breakAt === 'number' ? `; the job fails below **${breakAt}%**.` : '.') +
    (typeof high === 'number' ? ` (Good from ${high}%, poor below ${low}%.)` : ''),
  '',
  '| File | Score % | Killed | Timeout | Survived | No coverage | Ignored | Errors |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...files.map(([name, f]) => row(`\`${name}\``, tally(f.mutants))),
  row('**All**', all),
  '',
  'A survivor is a change to the code that no test noticed. The HTML report',
  "in this job's `mutation-report-<module>` artifact shows each one in its file.",
];
console.log(lines.join('\n'));
