// Upgrade corpus (#559): every saved map in src/test/upgrade-corpus must load
// in this build exactly as it did in the last release.
//
// The corpus (manifest.json says where each file comes from and its schema
// version):
// - the demo dashboards and test fixtures of every release tag, v1.0.0 to
//   v1.7.2, one map per distinct saved shape;
// - the original knightss27 plugin's demo maps (schema before v1), and a map
//   drawn with its v0.4.3 editor, built-in icons included (#722);
// - panel JSON users attached to closed issues (#364, #375);
// - hand-made edge cases: every schema version 0-14 in the shape the plugin
//   saved it, an unknown future version, missing settings, old scale formats,
//   partial links, malformed values, templated queries, VIA chains, unusual
//   units, signed values, background images, every option at a non-default
//   value, a scale with nothing to show, and a generated 400-node map.
//
// baseline.json is what the build named in its `ref` did with each map,
// recorded by running src/test/upgradeCorpusHarness.tsx on it: a release
// tag, or the commit a release is cut from:
//
//   npm run upgrade-corpus:record -- v1.8.0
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
// The write's hash, left out: what a write changes, without its digest.
const withoutShas = (v: unknown): unknown =>
  JSON.parse(JSON.stringify(v), (k, x) => (k === 'sha' && typeof x === 'string' ? '<sha>' : x));
// A render whose link labels moved clear of what hid them (labelClearance.ts,
// #722): a value label under a node, on another label, or on a parallel
// link's line or arrowhead, and a port label on a node, on a label, or with
// another link's line through it, each go to the nearest clear spot. The same
// elements, counts and text; only where those labels are drawn, and the ✕
// badges that are placed clear of them, so the digest and the markup's length
// differ. A digest cannot say which labels moved:
// src/upgradeCorpus.labelClearance.test.tsx draws every corpus map with the
// step and without, and checks that each label that moved had a problem (or
// made way for one that did), and that no other element changed. Where the
// map also changed in another way that keeps its elements (a recolored node
// label, #557; a ✕ badge moved off a port label, #722; a port label kept by
// its own line beside parallel links, #722), this covers both: the same
// elements, drawn differently.
const labelsCleared = (baseline: unknown, actual: unknown) => {
  const withoutDigest = (v: unknown): unknown =>
    JSON.parse(JSON.stringify(v), (k, x) =>
      (k === 'sha' && typeof x === 'string') || (k === 'bytes' && typeof x === 'number') ? '<digest>' : x
    );
  expect(withoutDigest(actual)).toEqual(withoutDigest(baseline));
  expect(actual).not.toEqual(baseline);
};
// A render in which a value label on a link through a VIA point or waypoints
// is laid out back off the link's own arrowhead, along its piece of the link
// (offOwnArrowheads in WeathermapPanel.tsx, #722). The same elements, counts
// and text; only where that one label is drawn, so the digest differs, and
// the markup's length by the digits of the label's new place: `bytes` more
// than the baseline, which is a different number with the rule taken out
// wherever the two places are not written with as many digits. A digest
// cannot say which label moved, or how far:
// src/upgradeCorpus.ownArrowheads.test.tsx draws every corpus map with the
// rule and without, with the corpus data and with none, names the maps it
// changes and each label it moves (on v1.6.9-polyline-links CORE-B's label
// on its link to INET, which runs through two waypoints: 8.6 units, and 6.6
// as "no data"; on v1.5.12-rack-cabling one label on a cable through VIA
// points: 10.1 units, and another, 9.1, with no data), and checks that no
// other element changed. On v1.5.12-rack-cabling the clearance step moves
// labels too (labelsCleared, below): `bytes` is what both come to.
const labelsOffOwnArrowheads =
  (bytes: number) =>
  (baseline: unknown, actual: unknown): void => {
    // editMode holds its render beside the writes, which stay as they were.
    const editMode = (v: unknown) => typeof v === 'object' && v !== null && 'writes' in v;
    if (editMode(baseline)) {
      const [b, a] = [baseline, actual] as Array<{ render: Digest }>;
      expect({ ...a, render: undefined }).toEqual({ ...b, render: undefined });
      labelsOffOwnArrowheads(bytes)(b.render, a.render);
      return;
    }
    const [b, a] = [baseline, actual] as Digest[];
    const rest = (d: Digest) => ({ ...d, sha: undefined, bytes: undefined });
    expect(rest(a)).toEqual(rest(b));
    expect(a.sha).not.toBe(b.sha);
    expect(a.bytes - b.bytes).toBe(bytes);
  };
// #722: icon paths into the original knightss27 plugin's folder are drawn
// from this plugin's copy of the icon, and the panel editor saves them so.
// The drawing differs only in those paths: the same elements and text, each
// such icon longer by the difference in the folder names.
const OLD_PLUGIN_DIR = 'public/plugins/knightss27-weathermap-panel/icons/';
const PLUGIN_DIR = 'public/plugins/tamirsuliman-weathermap-panel/icons/';
type Digest = { sha: string; bytes: number };
const iconsMoved = (icons: number) => (baseline: unknown, actual: unknown) => {
  const [b, a] = [baseline, actual] as Digest[];
  const rest = (d: Digest) => ({ ...d, sha: undefined, bytes: undefined });
  expect(rest(a)).toEqual(rest(b));
  expect(a.sha).not.toBe(b.sha);
  expect(a.bytes - b.bytes).toBe(icons * (PLUGIN_DIR.length - OLD_PLUGIN_DIR.length));
};
const movedPath = (change: string) =>
  change.startsWith('~') &&
  /\.nodeIcon\.src: /.test(change) &&
  change.includes(`"${OLD_PLUGIN_DIR.slice(0, 40)}`) &&
  change.includes(`-> "${PLUGIN_DIR.slice(0, 40)}`);
// upstream-v0.4.3-icons draws 5 icons; its links keep 8 copies of their ends.
const v043Icons = { nodes: 5, linkEnds: 8 };
// #722: each value of a link tooltip row sits in a span that keeps it on one
// line. The same elements and text; the markup longer by one span per value,
// at least the Usage row's two.
const NOWRAP_SPAN = '<span style="white-space: nowrap;"></span>'.length;
// #450: the link tooltip's chart is Grafana's time series panel, and the
// tooltip draws the chart's time axis itself, its tick labels under the chart.
// A tooltip with a chart keeps its elements and its text, and gains the tick
// labels before the key's labels ("00:00:01.00000:00:01.50000:00:02.000": the
// corpus range is one second long, so its ticks are written to the
// millisecond). The digest keeps a tooltip's first 300 characters, so on a
// long tooltip the labels may be cut short or fall past the end. A tooltip
// without a chart changes as before: its values kept whole (#722).
const TICK = String.raw`\d\d:\d\d:\d\d\.\d{3}`;
const TICKS = new RegExp(`(?:${TICK}){2,3}`);
const chartIsGrafanas = (baseline: unknown, actual: unknown) => {
  if (baseline === null) {
    expect(actual).toBeNull();
    return;
  }
  const [b, a] = [baseline, actual] as Array<Digest & { text?: string }>;
  const rest = (d: Digest) => ({ ...d, sha: undefined, bytes: undefined, text: undefined });
  expect(rest(a)).toEqual(rest(b));
  expect(a.sha).not.toBe(b.sha);
  const recorded = (d: { text?: string }) => (d.text ?? '').replace(/…$/, '');
  const [was, is] = [recorded(b), recorded(a)];
  if (is === was) {
    // No chart: the markup is longer by one span per value and by nothing
    // else. Only where the recorded text was cut can a chart's times fall past
    // its end; the old chart's markup is then gone and the time axis's is in,
    // so the length says nothing about the spans.
    const spans = (a.bytes - b.bytes) / NOWRAP_SPAN;
    const pastTheCut = (b.text ?? '').endsWith('…');
    expect(pastTheCut || (Number.isInteger(spans) && spans >= 2)).toBe(true);
    return;
  }
  const times = TICKS.exec(is);
  if (times) {
    expect(is.slice(0, times.index)).toBe(was.slice(0, times.index));
    expect(was.slice(times.index).startsWith(is.slice(times.index + times[0].length))).toBe(true);
    return;
  }
  // Cut short by the 300 characters: what is left of the labels ends the text.
  const cut = /\d[\d:.]*$/.exec(is);
  expect(cut).not.toBeNull();
  expect(cut![0].length).toBeLessThan(36);
  expect(is.slice(0, cut!.index)).toBe(was.slice(0, cut!.index));
};
// A render whose node labels on a status fill (Color Target = Background or
// Both) changed colour (1.8.4): the same elements, counts, text and markup
// length (a 7-character hex colour for another), only the digest different.
// In the rack and layer demos (Background) the port labels, white (#ffffff)
// or the theme's text (#e6e9ef) on green (#73BF69, 2.2:1) and red (#F2495C,
// 3.2:1), are black. In the other demos (Both) a down node's white label on
// its red (#F2495C) fill is black.
const labelsRecolored = (baseline: unknown, actual: unknown) => {
  // editMode holds its render beside the writes, which stay as they were.
  const editMode = (v: unknown) => typeof v === 'object' && v !== null && 'writes' in v;
  if (editMode(baseline)) {
    const [b, a] = [baseline, actual] as Array<{ render: Digest }>;
    expect({ ...a, render: undefined }).toEqual({ ...b, render: undefined });
    labelsRecolored(b.render, a.render);
    return;
  }
  const [b, a] = [baseline, actual] as Digest[];
  expect({ ...a, sha: undefined }).toEqual({ ...b, sha: undefined });
  expect(a.sha).not.toBe(b.sha);
};
// A map with no thresholds and no Scale Title (#722): its color scale, an
// element with nothing in it, is no longer drawn. The same elements, counts
// and text but for that one, and the markup shorter by exactly that element:
// its box and its empty title line. `textColor` is the theme's text color in
// it: the light theme's is one character longer.
const emptyScale = (textColor: string) =>
  `<div data-testid="color-scale" css="position: relative; padding: 10px; display: flex; flex-direction: column; color: ${textColor}; z-index: 2; width: fit-content; pointer-events: none; top: 0%; left: 0%;"><div css="font-weight: bold; padding: 5px 0px; font-size: 16px; color: #ffffff;"></div></div>`;
const DARK_TEXT = 'rgb(204, 204, 220)';
// #722: the status legend's color swatches are dots on every Grafana, their
// radius 100% where it was the theme's default, 2 px in these renders (and
// on Grafana 11, where they were squares): one character longer each. The
// same elements, counts and text. src/WeathermapPanel.legendCard.test.tsx
// checks they are round at Grafana 11's radius and at Grafana 12's.
const ROUND_DOT_BYTES = 'border-radius: 100%'.length - 'border-radius: 2px'.length;
const dotsRound = (swatches: number) => {
  const round = (baseline: unknown, actual: unknown): void => {
    // editMode holds its render beside the writes, which stay as they were.
    const editMode = (v: unknown) => typeof v === 'object' && v !== null && 'writes' in v;
    if (editMode(baseline)) {
      const [b, a] = [baseline, actual] as Array<{ render: Digest }>;
      expect({ ...a, render: undefined }).toEqual({ ...b, render: undefined });
      round(b.render, a.render);
      return;
    }
    const [b, a] = [baseline, actual] as Digest[];
    const rest = (d: Digest) => ({ ...d, sha: undefined, bytes: undefined });
    expect(rest(a)).toEqual(rest(b));
    expect(a.sha).not.toBe(b.sha);
    expect(a.bytes - b.bytes).toBe(swatches * ROUND_DOT_BYTES);
  };
  return round;
};
// `grown`: what other changes listed with it add to the markup.
const emptyScaleGone = (textColor: string, grown = 0) => {
  const gone = (baseline: unknown, actual: unknown): void => {
    // editMode holds its render beside the writes, which stay as they were.
    const editMode = (v: unknown) => typeof v === 'object' && v !== null && 'writes' in v;
    if (editMode(baseline)) {
      const [b, a] = [baseline, actual] as Array<{ render: Digest }>;
      expect({ ...a, render: undefined }).toEqual({ ...b, render: undefined });
      gone(b.render, a.render);
      return;
    }
    const [b, a] = [baseline, actual] as Array<Digest & { counts: Record<string, number> }>;
    expect(b.counts['color-scale']).toBe(1);
    const others = Object.fromEntries(Object.entries(b.counts).filter(([name]) => name !== 'color-scale'));
    const rest = (d: Digest) => ({ ...d, sha: undefined, bytes: undefined });
    expect(rest(a)).toEqual({ ...rest(b), counts: others });
    expect(a.sha).not.toBe(b.sha);
    expect(b.bytes - a.bytes).toBe(emptyScale(textColor).length - grown);
  };
  return gone;
};
// #722: a saved link the panel won't open offers no click. hostile-strings'
// first link has javascript:alert(document.cookie) on its A side: that half,
// its arrowhead and its value label lose their pointer cursor (in the editor,
// the half and arrowhead: its value label had none there), its keyboard stop
// is a graphic, not a link, and its tooltip drops "Click to see more.". The
// same elements, counts and text; the markup shorter by exactly those.
const POINTER = ' style="cursor: pointer;"'.length;
const LINK_ROLE_TO_IMG = 'link'.length - 'img'.length;
const unusableLinkOffersNothing = (pointers: number, roles: number) => {
  const offersNothing = (baseline: unknown, actual: unknown): void => {
    // editMode holds its render beside the writes, which stay as they were.
    const editMode = (v: unknown) => typeof v === 'object' && v !== null && 'writes' in v;
    if (editMode(baseline)) {
      const [b, a] = [baseline, actual] as Array<{ render: Digest }>;
      expect({ ...a, render: undefined }).toEqual({ ...b, render: undefined });
      offersNothing(b.render, a.render);
      return;
    }
    const [b, a] = [baseline, actual] as Digest[];
    const rest = (d: Digest) => ({ ...d, sha: undefined, bytes: undefined });
    expect(rest(a)).toEqual(rest(b));
    expect(a.sha).not.toBe(b.sha);
    expect(b.bytes - a.bytes).toBe(pointers * POINTER + roles * LINK_ROLE_TO_IMG);
  };
  return offersNothing;
};
// Its tooltip changes as every link tooltip does (chartIsGrafanas), less the
// "Click to see more." row.
const CLICK_ROW = (fontSize: string) =>
  `<div style="font-size: ${fontSize}; padding-bottom: 4px;">Click to see more.</div>`;
const tooltipOffersNothing = (fontSize: string) => (baseline: unknown, actual: unknown) => {
  const b = baseline as Digest & { text: string };
  expect(b.text).toContain('Click to see more.');
  expect((actual as { text: string }).text).not.toContain('Click to see more.');
  chartIsGrafanas(
    { ...b, text: b.text.replace('Click to see more.', ''), bytes: b.bytes - CLICK_ROW(fontSize).length },
    actual
  );
};
// #722: a map saved before Missing data shows as (#568), drawn with no data
// at all, is drawn Unknown, not with every link and node DOWN: the ✕ badges
// of down links and nodes go (with the <g>, <circle> and <text> each is drawn
// with), and the links and nodes are drawn and named as unknown. The same
// elements but for those, the markup different. A digest says no more than
// that: src/upgradeCorpus.missingData.test.tsx draws each map with no data as
// the panel drew it set to Unknown, and checks the two are the same, and
// that with data each map is drawn exactly as before. `gone` names other
// elements a change listed for the map took out.
const DOWN_BADGES = ['link-down-marker', 'node-down-badge'];
const BADGE_PARTS = ['<g>', '<circle>', '<text>'];
const unknownWithNoData =
  (gone: string[] = []) =>
  (baseline: unknown, actual: unknown) => {
    const [b, a] = [baseline, actual] as Array<Digest & { counts: Record<string, number> }>;
    new Set([...Object.keys(b.counts), ...Object.keys(a.counts)]).forEach((name) => {
      if (DOWN_BADGES.includes(name) || gone.includes(name)) {
        expect([name, a.counts[name]]).toEqual([name, undefined]);
      } else if (BADGE_PARTS.includes(name)) {
        expect(a.counts[name] ?? 0).toBeLessThanOrEqual(b.counts[name] ?? 0);
      } else {
        expect([name, a.counts[name]]).toEqual([name, b.counts[name]]);
      }
    });
    const rest = (d: Digest) => ({ ...d, sha: undefined, bytes: undefined, counts: undefined });
    expect(rest(a)).toEqual(rest(b));
    expect(a.sha).not.toBe(b.sha);
  };
// #722: in the light theme the status and animation legends on a dark map
// are cards in the dark theme's colors, not white ones. The same elements,
// counts and text, only their colors different; upgradeCorpus.missingData
// checks that nothing else is drawn differently. `gone` as above.
const cardsFollowTheMap =
  (gone: string[] = []) =>
  (baseline: unknown, actual: unknown) => {
    const [b, a] = [baseline, actual] as Array<Digest & { counts: Record<string, number> }>;
    expect((b.counts['status-legend'] ?? 0) + (b.counts['animation-legend'] ?? 0)).toBeGreaterThan(0);
    const counts = Object.fromEntries(Object.entries(b.counts).filter(([name]) => !gone.includes(name)));
    const rest = (d: Digest) => ({ ...d, sha: undefined, bytes: undefined });
    expect(rest(a)).toEqual({ ...rest(b), counts });
    expect(a.sha).not.toBe(b.sha);
  };
const CHANGES: Change[] = [
  // A map saved before Missing data shows as is drawn Unknown when its
  // queries return nothing at all (#722): every map in the corpus bound to a
  // series, drawn with no data. These come first: some of these maps' no
  // data renders were listed below for labels that moved clear (#722) or a
  // recolored node label (#557), which change no element; drawn unknown, the
  // ✕ badges those placed are gone too. hostile-strings' no data render is
  // also listed just below, for its link that offers no click: its unknown
  // check, which reads only elements and text, covers that too.
  {
    maps: [
      'absolute-scale-bps',
      'all-layers-hidden',
      'all-options-non-default',
      'background-embedded',
      'background-linked',
      'background-unsafe',
      'duplicate-labels-queries',
      'empty-panel-size',
      'future-v15-complete',
      'future-v99-partial',
      'hostile-strings',
      'issue-364',
      'issue-375',
      'link-missing-side',
      'link-to-deleted-node',
      'missing-font-sizing',
      'missing-grid',
      'missing-link-label',
      'missing-panel',
      'missing-scale-array',
      'missing-scale-settings',
      'missing-settings',
      'missing-tooltip',
      'node-icon-null',
      'null-link',
      'null-settings-leaves',
      'partial-link-no-nodes',
      'partial-link-one-node',
      'scale-decimal-named-colors',
      'scale-empty',
      'scale-object-on-v14',
      'scale-string-percents',
      'scale-unsorted-duplicates',
      'schema-v00-unversioned',
      'schema-v01',
      'schema-v02',
      'schema-v03',
      'schema-v04',
      'schema-v05',
      'schema-v06',
      'schema-v07',
      'schema-v08',
      'schema-v09',
      'schema-v10',
      'schema-v11',
      'schema-v12',
      'schema-v13',
      'schema-v14-upstream',
      'signed-dbm',
      'string-numbers',
      'templated-queries',
      'units-unusual',
      'upstream-branch-2021-11-21-all_dashboards',
      'upstream-v0.0.4-all_dashboards',
      'upstream-v0.0.5-all_dashboards',
      'upstream-v0.0.8-all_dashboards',
      'upstream-v0.4.3-icons',
      'v1.0.0-all_dashboards',
      'v1.5.11-capacity-planning',
      'v1.5.11-device-health',
      'v1.5.11-floorplan',
      'v1.5.11-global-backbone',
      'v1.5.11-incident-replay',
      'v1.5.11-multihop',
      'v1.5.11-parallel-lag',
      'v1.5.11-rack-ports',
      'v1.5.11-wan-utilization',
      'v1.5.12-rack-cabling',
      'v1.5.12-rack-interactive',
      'v1.6.0-animated-traffic',
      'v1.6.0-bgp-neighbor-map.example',
      'v1.6.0-bgp-neighbors',
      'v1.6.21-tooltip-dashboard',
      'v1.6.30-fttx-pon',
      'v1.6.30-wan-elastic',
      'v1.6.4-port-label-offset',
      'v1.6.8-drag-arrange',
      'v1.6.9-polyline-links',
      'v1.6.9-polyline-offset',
      'v1.7.0-bgp-neighbors',
      'v1.7.0-global-backbone',
      'v1.7.0-layer-visibility',
      'v1.7.0-optical-levels',
      'v1.7.0-rack-cabling',
      'v1.7.0-rack-interactive',
      'v1.7.1-dwdm-ring',
      'version-fractional',
      'version-string',
      'via-chains',
    ],
    parts: ['render.noData'],
    why: 'A map saved before Missing data shows as is drawn Unknown, not DOWN, when its queries return nothing (#722)',
    verify: unknownWithNoData(),
  },
  {
    // Its empty color scale isn't drawn either (#722, below).
    maps: ['scale-cleared'],
    parts: ['render.noData'],
    why: 'A map saved before Missing data shows as is drawn Unknown, not DOWN, when its queries return nothing, and a color scale with no thresholds and no Scale Title is not drawn (#722)',
    verify: unknownWithNoData(['color-scale']),
  },
  {
    maps: ['hostile-strings'],
    parts: ['render.view', 'render.light', 'render.noData'],
    why: "A saved link the panel won't open offers no click: no pointer cursor, no link role (#722)",
    verify: unusableLinkOffersNothing(3, 1),
  },
  {
    maps: ['hostile-strings'],
    parts: ['editMode'],
    why: "A saved link the panel won't open offers no click: no pointer cursor (#722)",
    verify: unusableLinkOffersNothing(2, 0),
  },
  {
    maps: ['hostile-strings'],
    parts: ['render.linkTooltip'],
    why: "A saved link the panel won't open offers no click: no Click to see more. (#722); each tooltip value stays on one line (#722) and the chart is Grafana's time series panel (#450)",
    verify: tooltipOffersNothing('9px'),
  },
  // In the light theme the legend cards on a dark map are dark (#722).
  {
    maps: ['all-layers-hidden'],
    parts: ['render.light'],
    why: 'In the light theme the status and animation legends on a dark map are dark cards (#722)',
    verify: cardsFollowTheMap(),
  },
  {
    maps: ['scale-cleared'],
    parts: ['render.light'],
    why: 'In the light theme the status and animation legends on a dark map are dark cards, and a color scale with no thresholds and no Scale Title is not drawn (#722)',
    verify: cardsFollowTheMap(['color-scale']),
  },
  // Link labels keep clear of nodes, of each other and of other links' lines
  // and arrowheads (#722). These come first: a map listed again below for a
  // recolored node label (#557) changed in both ways. So did the renders in
  // which a down link's ✕ badge moved off a port label (#722, 1.8.3): one
  // badge on bgp-core1-core2-ipv4 (7 px) in the three bgp maps with no data,
  // and one on link-edge-2<->site-nyc/a (6 px) in every render of
  // v1.6.0-animated-traffic. And so did the two rack-interactive maps in the
  // view and light renders: a node with a mapped status is named for a screen
  // reader as its tooltip names it (#722), the Status Legend's label for its
  // color ("status up / powered") where it read the raw number. Only those
  // aria-labels differ: the same elements, counts and visible text, which is
  // what labelsCleared checks.
  //
  // Before them, the renders in which a value label on a link through VIA
  // points or waypoints is also laid out back off the link's own arrowhead
  // (#722, 1.8.10): the first entry that names a map's part is the one that
  // checks it. Their no data renders are checked by the Unknown entry at the
  // top, which reads elements and text: the label moves add or remove none.
  {
    maps: ['v1.6.9-polyline-links'],
    parts: ['render.view', 'render.light', 'editMode'],
    why: "A value label on a link through VIA points or waypoints is laid out off the link's own arrowhead (#722)",
    verify: labelsOffOwnArrowheads(1),
  },
  {
    maps: ['v1.5.12-rack-cabling'],
    parts: ['render.view', 'render.light', 'editMode'],
    why: "Link labels with a problem move to the nearest clear spot, and a value label on a link through VIA points is laid out off the link's own arrowhead (#722)",
    verify: labelsOffOwnArrowheads(-4),
  },
  {
    // The corpus map saved as Color Scale -> Clear All leaves one, with no
    // Scale Title. No other corpus map has a scale with nothing to show.
    maps: ['scale-cleared'],
    parts: ['render.view', 'editMode'],
    why: "A color scale with no thresholds and no Scale Title is not drawn, and the status legend's two swatches are dots (#722)",
    verify: emptyScaleGone(DARK_TEXT, 2 * ROUND_DOT_BYTES),
  },
  {
    maps: ['all-layers-hidden'],
    parts: ['render.view', 'editMode'],
    why: "The status legend's two swatches are dots on every Grafana (#722)",
    verify: dotsRound(2),
  },
  {
    maps: [
      'all-options-non-default',
      'huge-generated-400x600',
      'malformed-positions',
      'v1.5.11-capacity-planning',
      'v1.5.11-device-health',
      'v1.5.11-floorplan',
      'v1.5.11-global-backbone',
      'v1.5.11-incident-replay',
      'v1.5.11-wan-utilization',
      'v1.5.12-rack-cabling',
      'v1.5.12-rack-interactive',
      'v1.6.0-animated-traffic',
      'v1.6.30-fttx-pon',
      'v1.6.30-wan-elastic',
      'v1.6.4-port-label-offset',
      'v1.6.8-drag-arrange',
      'v1.6.9-polyline-offset',
      'v1.7.0-rack-cabling',
      'v1.7.0-rack-interactive',
    ],
    parts: ['render.view', 'render.light', 'render.noData', 'editMode'],
    why: 'Link labels with a problem move to the nearest clear spot (#722)',
    verify: labelsCleared,
  },
  {
    // These two changed twice. A port label that still has a problem where
    // the labels are laid out is looked for once more, further than the
    // first time (#722, the second look: clearPortLabels in
    // WeathermapPanel.tsx). With the corpus's text (1 px a character) that
    // moves one label on each: "EIG-1" off the NYC–LON line, along its own
    // to where it is clearly nearer its own (8 px from it, 13 from NYC–LON);
    // and the second "eth1", laid out 17 px off its line by its Port Label
    // Distance, on the line of the link above, to between that line and its
    // own (6.5 px from its own, 12 from that one). The same elements, drawn
    // differently; src/upgradeCorpus.portLabelWiderLook.test.tsx reads where
    // the two labels are, and that no other label of any corpus map moved.
    maps: ['v1.7.0-global-backbone', 'v1.7.0-layer-visibility'],
    parts: ['render.view', 'render.light', 'render.noData', 'editMode'],
    why: 'Link labels with a problem move to the nearest clear spot, and a port label left on another link’s line is looked for further along its own (#722)',
    verify: labelsCleared,
  },
  {
    // The three BGP maps changed twice. EDGE1 has two sessions to TRANSIT-A,
    // two lines side by side with the port label "AS64500" on each. With the
    // corpus's text (1 px a character) one of the two was lifted off a value
    // label past the other session's line, and read as that session's. Port
    // labels beside parallel links stay by their own lines, in the order of
    // the lines (#722): it is now beside its own. The same elements, drawn
    // differently; src/upgradeCorpus.portLabelOrder.test.tsx reads where the
    // two labels are.
    maps: ['v1.6.0-bgp-neighbor-map.example', 'v1.6.0-bgp-neighbors'],
    parts: ['render.view', 'render.light', 'render.noData', 'render.nullsDropped', 'editMode'],
    why: 'Link labels with a problem move to the nearest clear spot, and a port label beside parallel links stays by its own line (#722)',
    verify: labelsCleared,
  },
  {
    maps: ['v1.7.0-bgp-neighbors'],
    parts: ['render.view', 'render.light', 'render.nullsDropped', 'editMode'],
    why: 'Link labels with a problem move to the nearest clear spot, and a port label beside parallel links stays by its own line (#722)',
    verify: labelsCleared,
  },
  {
    // The renders these maps have besides: scrubbed on the timeline, or with null samples dropped.
    maps: ['all-options-non-default', 'v1.5.11-incident-replay'],
    parts: ['render.scrubbed'],
    why: 'Link labels with a problem move to the nearest clear spot (#722)',
    verify: labelsCleared,
  },
  {
    // Scrubbed back on the timeline, the map's corner timestamp gives the time
    // picked, not the end of the range (#722): one digit of the stamp, past
    // where the digest's text is cut, so the same elements, counts, text and
    // markup length, only the digest different. The stamp itself is pinned in
    // WeathermapPanel.renderControl.test.tsx ("a signed dBm map scrubbed back
    // on the timeline") and WeathermapPanel.timestampTimeline.test.tsx.
    maps: ['v1.7.1-dwdm-ring'],
    parts: ['render.scrubbed'],
    why: 'The corner timestamp gives the scrubbed time, not the end of the range (#722)',
    verify: (baseline, actual) => {
      const [b, a] = [baseline, actual] as Digest[];
      expect({ ...a, sha: undefined }).toEqual({ ...b, sha: undefined });
      expect(a.sha).not.toBe(b.sha);
    },
  },
  {
    maps: ['malformed-positions'],
    parts: ['render.nullsDropped'],
    why: 'Link labels with a problem move to the nearest clear spot (#722)',
    verify: labelsCleared,
  },
  {
    // The other rack and layer demos are recolored too, and listed above: their link labels also move (#722).
    maps: ['v1.5.11-rack-ports'],
    parts: ['render.view', 'render.light', 'render.noData', 'editMode'],
    why: 'A node label on its status fill (Color Target = Background) takes a colour that reads on it (#557)',
    verify: labelsRecolored,
  },
  {
    // Color Target = Both: a node that is down in these renders. So it is
    // in eleven more demos, listed above: their link labels also move (#722).
    maps: ['v1.5.11-multihop', 'v1.5.11-parallel-lag', 'v1.6.9-polyline-links'],
    parts: ['render.view', 'render.light', 'render.noData', 'editMode'],
    why: 'A node label on its status fill (Color Target = Both) takes a colour that reads on it (#557)',
    verify: labelsRecolored,
  },
  {
    maps: '*',
    parts: ['render.linkTooltip'],
    why: "Each tooltip value stays on one line (#722); the chart is Grafana's time series panel, with the tooltip's own time axis under it (#450)",
    verify: chartIsGrafanas,
  },
  {
    // The editor opened on a panel with no map writes a new map, and a new
    // map now saves settings.fontSizing.minOnScreen: 9 (#545) and
    // settings.link.portLabelsOutside: true (#557). No saved map is given
    // either setting. The whole new map is pinned by a snapshot in
    // forms/WeathermapBuilder.test.tsx ("the new map the editor writes for a
    // panel with no map, whole"); here, the same single write, only its
    // digest different.
    maps: ['no-weathermap'],
    parts: ['editor'],
    why: 'A new map saves Minimum Label Size 9 px (#545) and port labels outside parallel links (#557)',
    verify: (baseline, actual) => {
      expect(withoutShas(actual)).toEqual(withoutShas(baseline));
      expect(actual).not.toEqual(baseline);
    },
  },
  {
    maps: ['upstream-v0.4.3-icons'],
    parts: ['render.view', 'render.light', 'render.noData'],
    why: '#722: knightss27 icon paths draw from this plugin',
    verify: iconsMoved(v043Icons.nodes),
  },
  {
    maps: ['upstream-v0.4.3-icons'],
    parts: ['editMode'],
    why: '#722: the panel editor saves the new icon paths, once, and nothing else',
    verify: (baseline, actual) => {
      const [b, a] = [baseline, actual] as Array<{
        calls: number;
        writes: Array<{ changes: string[] }>;
        render: Digest;
      }>;
      expect([b.calls, b.writes]).toEqual([0, []]);
      expect(a.calls).toBe(1);
      expect(a.writes[0].changes).toHaveLength(v043Icons.nodes + v043Icons.linkEnds);
      expect(a.writes[0].changes.filter((c) => !movedPath(c))).toEqual([]);
      iconsMoved(v043Icons.nodes)(b.render, a.render);
    },
  },
  {
    maps: ['upstream-v0.4.3-icons'],
    parts: ['feedback'],
    why: '#722: one write in the panel editor, none viewed',
    verify: (baseline, actual) => expect(actual).toEqual({ ...(baseline as object), edit: 1 }),
  },
  {
    maps: ['upstream-v0.4.3-icons'],
    parts: ['roundTrip'],
    why: '#722: the saved write loads again with no further write, drawn the same',
    verify: (baseline, actual) => {
      expect(baseline).toBeNull();
      expect(actual).toEqual({ secondLoad: { calls: 0, writes: [] }, sameRender: true });
    },
  },
];

// Known bugs that break an invariant on this build as on the release.
type Invariant = 'renders' | 'editorOpens' | 'settles' | 'exportsUnchanged' | 'leavesOptionsAlone';
// 1.8.0 fixed every one the corpus found. An entry reads
// 'hostile-strings': { invariants: ['renders'], issue: '#574' }.
const KNOWN_BUGS: Record<string, { invariants: Invariant[]; issue: string }> = {};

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

const sorted = (xs: string[]) => [...xs].sort();

export const corpusSuite = (shard: number) => {
  const picked = manifest.filter((e) => !ONLY || e.id.includes(ONLY));
  const entries = picked.filter((e) => shardOf.get(e.id) === shard);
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

  // A map must not drop out of a run unnoticed: one dealt to a shard with no
  // test file, one the manifest no longer lists, or one with no baseline
  // would each pass by never running. Every shard checks the whole corpus,
  // so a deleted shard file fails in the others.
  if (!ONLY && !RECORD) {
    test('every map runs: shard files, manifest, baseline and map files agree', () => {
      const shardFiles = fs
        .readdirSync(path.join(__dirname, '..'))
        .filter((f) => /^upgradeCorpus\.\d+\.test\.tsx$/.test(f));
      expect(sorted(shardFiles)).toEqual(
        sorted(Array.from({ length: SHARDS }, (_, i) => `upgradeCorpus.${i + 1}.test.tsx`))
      );
      const ids = manifest.map((e) => e.id);
      expect(ids.length).toBeGreaterThan(0);
      expect(sorted(Object.keys(baseline.results))).toEqual(sorted(ids));
      expect(sorted(manifest.map((e) => e.file))).toEqual(sorted(ids.map((id) => `maps/${id}.json`)));
      const mapFiles = fs.readdirSync(path.join(DIR, 'maps')).filter((f) => f.endsWith('.json'));
      expect(sorted(mapFiles)).toEqual(sorted(ids.map((id) => `${id}.json`)));
    });
  }

  if (ONLY && picked.length === 0) {
    test(`UPGRADE_CORPUS_ONLY=${ONLY} picks a corpus map`, () => {
      throw new Error(`UPGRADE_CORPUS_ONLY=${ONLY} matches no map id in manifest.json`);
    });
    return;
  }
  if (entries.length === 0) {
    if (ONLY) {
      // UPGRADE_CORPUS_ONLY picked maps, none of them in this shard (Jest
      // fails a describe.each given no rows).
      test.skip('none of the picked corpus maps is in this shard', () => {});
    } else {
      test(`shard ${shard} has corpus maps`, () => {
        throw new Error(`no corpus map is dealt to shard ${shard}: fewer maps than SHARDS (${SHARDS})`);
      });
    }
    return;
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
