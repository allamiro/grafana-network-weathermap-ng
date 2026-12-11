// Upgrade corpus (#559): every saved map in src/test/upgrade-corpus must load
// in this build exactly as it did in the last release.
//
// The corpus (manifest.json says where each file comes from and its schema
// version):
// - the demo dashboards and test fixtures of every release tag, v1.0.0 to
//   v1.7.2, one map per distinct saved shape;
// - the original knightss27 plugin's demo maps (schema before v1);
// - panel JSON users attached to closed issues (#364, #375);
// - hand-made edge cases: every schema version 0-14 in the shape the plugin
//   saved it, an unknown future version, missing settings, old scale formats,
//   partial links, malformed values, templated queries, VIA chains, unusual
//   units, signed values, background images, every option at a non-default
//   value, and a generated 400-node map.
//
// baseline.json is what the release named in its `ref` did with each map,
// recorded by running src/test/upgradeCorpusHarness.tsx on that release:
//
//   npm run upgrade-corpus:record -- v1.7.2
//
// Every part of the harness result (see the harness) must equal the
// baseline, unless CHANGES below lists it. Independently of the baseline,
// every map must render, open in the editor, export unchanged, and stop
// writing once its first write is saved, unless KNOWN_BUGS lists it.
//
// A difference this test finds is either a bug (file an issue; fix it) or an
// intended change (list it in CHANGES with the PR that makes it). A listed
// entry must still apply: once a bug is fixed, or a release ships and the
// baseline is re-recorded from it, the entry fails until it is removed.
//
// `npm run test:corpus` runs it: a jest project of its own (jest.config.js),
// left out of `npm run test:ci`. It runs in SHARDS test files
// (src/upgradeCorpus.<n>.test.tsx), so jest spreads it over its workers;
// maps are dealt to shards by file size.
//
// UPGRADE_CORPUS_ONLY=<text> runs the maps whose id contains <text>;
// UPGRADE_CORPUS_DUMP=<dir> writes each map's normalized markup there.
import fs from 'fs';
import path from 'path';
import { CorpusEntry, CorpusResult, FEEDBACK_CAP, runCorpusMap } from './upgradeCorpusHarness';

export const SHARDS = 4;
const DIR = path.join(__dirname, 'upgrade-corpus');
const manifest: CorpusEntry[] = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const RECORD = process.env.UPGRADE_CORPUS_RECORD;
const DUMP = process.env.UPGRADE_CORPUS_DUMP;
const ONLY = process.env.UPGRADE_CORPUS_ONLY;

type Part =
  | 'render.view'
  | 'render.linkTooltip'
  | 'render.nodeTooltip'
  | 'render.light'
  | 'render.noData'
  | 'render.scrubbed'
  | 'render.nullsDropped'
  | 'load'
  | 'feedback'
  | 'mutated'
  | 'editMode'
  | 'editor'
  | 'export'
  | 'roundTrip';
const PARTS: Part[] = [
  'render.view',
  'render.linkTooltip',
  'render.nodeTooltip',
  'render.light',
  'render.noData',
  'render.scrubbed',
  'render.nullsDropped',
  'load',
  'feedback',
  'mutated',
  'editMode',
  'editor',
  'export',
  'roundTrip',
];
// One part of a result. A crash compares as a crash: its message is left
// out, so a known crash that changes wording (a renamed variable) is not a
// new difference. KNOWN_BUGS below tracks the crashes themselves.
const part = (r: CorpusResult | undefined, p: Part): unknown => {
  const v = p.split('.').reduce((o: unknown, k) => (o as Record<string, unknown> | undefined)?.[k], r);
  return v === undefined
    ? undefined
    : JSON.parse(JSON.stringify(v), (k, x) => (k === 'error' && typeof x === 'string' ? 'crashed' : x));
};

// Intended differences from the baseline. `maps` is a list of ids, or '*' for
// every map; `verify`, when given, checks the difference itself.
interface Change {
  maps: string[] | '*';
  parts: Part[];
  why: string;
  verify?: (baseline: unknown, actual: unknown) => void;
}
const CHANGES: Change[] = [
  {
    maps: '*',
    parts: ['render.linkTooltip'],
    why: '#537: the link tooltip title joins the two ends with "→" instead of "--->"',
    verify: (baseline, actual) => {
      const b = baseline as CorpusResult['render']['linkTooltip'];
      const a = actual as CorpusResult['render']['linkTooltip'];
      expect(a?.counts).toEqual(b?.counts);
      if (!b?.text) {
        expect(a?.text).toBe(b?.text);
        return;
      }
      // Still the old wording in the baseline: once it is re-recorded from
      // a release with #537, remove this entry.
      expect(b.text).toContain(' ---> ');
      const want = b.text.replace(/…$/, '').replace(' ---> ', ' → ');
      if (!b.text.endsWith('…')) {
        // The whole text was kept: only the arrow may differ.
        expect(a?.text).toBe(want);
        return;
      }
      // The digest keeps the first 300 characters and marks the cut with
      // "…": ours must be cut too, and start with what the baseline kept.
      expect(a?.text?.endsWith('…')).toBe(true);
      expect(a?.text?.slice(0, want.length)).toBe(want);
    },
  },
  {
    maps: ['no-weathermap'],
    parts: ['render.view', 'render.light', 'render.noData', 'editMode'],
    why: '#537: a panel with no map shows an empty state',
  },
];

// Known bugs that break an invariant on this build as on the release.
type Invariant = 'renders' | 'editorOpens' | 'settles' | 'exportsUnchanged' | 'leavesOptionsAlone';
const KNOWN_BUGS: Record<string, { invariants: Invariant[]; issue: string }> = {
  // A node background that is not hex or rgb() crashes the colour maths.
  'hostile-strings': { invariants: ['renders'], issue: '#574' },
  'scale-object-on-v14': { invariants: ['renders', 'editorOpens'], issue: '#580' },
  'null-link': { invariants: ['renders', 'editorOpens'], issue: '#581' },
  // A saved null reaches the panel on Grafana 11 (12 drops it on load).
  'null-settings-leaves': { invariants: ['renders'], issue: '#589' },
  'missing-nodes-links': { invariants: ['editorOpens'], issue: '#582' },
  'missing-scale-array': { invariants: ['editorOpens'], issue: '#582' },
  'node-icon-null': { invariants: ['editorOpens'], issue: '#582' },
  'string-numbers': { invariants: ['settles'], issue: '#584' },
  'v1.0.0-sample-weathermap': { invariants: ['settles', 'editorOpens'], issue: '#584' },
};

// Biggest maps first, dealt round-robin: every shard gets a similar load.
const bySize = [...manifest].sort(
  (a, b) =>
    fs.statSync(path.join(DIR, b.file)).size - fs.statSync(path.join(DIR, a.file)).size || a.id.localeCompare(b.id)
);
const shardOf = new Map(bySize.map((e, i) => [e.id, (i % SHARDS) + 1]));

const invariantHolds = (r: CorpusResult, inv: Invariant): boolean => {
  switch (inv) {
    case 'renders':
      return ![r.render.view, r.render.light, r.render.noData, r.render.nullsDropped, r.editMode.render].some(
        (d) => d?.error
      );
    case 'editorOpens':
      return !r.editor.error;
    case 'settles':
      return (
        r.feedback.calls < FEEDBACK_CAP &&
        r.feedback.edit < FEEDBACK_CAP &&
        (!r.roundTrip || r.roundTrip.secondLoad.calls === 0)
      );
    case 'exportsUnchanged':
      return r.export.equal;
    case 'leavesOptionsAlone':
      return !r.mutated;
  }
};
const INVARIANTS: Invariant[] = ['renders', 'editorOpens', 'settles', 'exportsUnchanged', 'leavesOptionsAlone'];

export const corpusSuite = (shard: number) => {
  const entries = manifest.filter((e) => shardOf.get(e.id) === shard && (!ONLY || e.id.includes(ONLY)));
  const recorded: Record<string, CorpusResult> = {};
  const baseline: { ref: string; results: Record<string, CorpusResult> } = RECORD
    ? { ref: '', results: {} }
    : JSON.parse(fs.readFileSync(path.join(DIR, 'baseline.json'), 'utf8'));

  // Record mode: each shard writes its own part, the record script merges them.
  afterAll(() => {
    if (RECORD) {
      const results = Object.fromEntries(
        Object.keys(recorded)
          .sort()
          .map((id) => [id, recorded[id]])
      );
      const out = { ref: process.env.UPGRADE_CORPUS_REF ?? 'unknown', results };
      fs.writeFileSync(`${RECORD}.${shard}`, JSON.stringify(out) + '\n');
    }
  });

  if (entries.length === 0) {
    test.skip('no corpus maps in this shard', () => {});
  }

  describe.each(entries.map((e) => [e.id, e] as const))('%s', (id, entry) => {
    let result: CorpusResult;

    beforeAll(async () => {
      const panel = JSON.parse(fs.readFileSync(path.join(DIR, entry.file), 'utf8'));
      const dump = DUMP
        ? (name: string, markup: string) => fs.writeFileSync(path.join(DUMP, `${id}.${name}.html`), markup)
        : undefined;
      // The corpus is full of maps that make the panel warn; keep the run quiet.
      const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
      try {
        result = await runCorpusMap(panel, dump);
      } finally {
        quiet.forEach((s) => s.mockRestore());
      }
      recorded[id] = result;
    }, 300000);

    if (RECORD) {
      test('recorded', () => expect(result).toBeDefined());
      return;
    }

    test('is in the baseline', () => expect(baseline.results[id]).toBeDefined());

    test.each(PARTS)('%s matches the baseline', (p) => {
      const expected = part(baseline.results[id], p);
      const actual = part(result, p);
      const change = CHANGES.find((c) => (c.maps === '*' || c.maps.includes(id)) && c.parts.includes(p));
      if (!change) {
        expect(actual).toEqual(expected);
      } else if (change.verify) {
        change.verify(expected, actual);
      } else {
        // Listed as changed: once it matches again, remove it from CHANGES.
        expect(actual).not.toEqual(expected);
      }
    });

    test.each(INVARIANTS)('%s', (inv) => {
      const known = KNOWN_BUGS[id]?.invariants.includes(inv);
      // A known bug that no longer reproduces fails too: remove its entry.
      expect(invariantHolds(result, inv)).toBe(!known);
    });
  });
};
