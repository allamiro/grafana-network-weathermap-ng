#!/usr/bin/env node
/* eslint-disable no-console */
// Deterministic large weathermaps for scale tests and measurements (#561).
//
// The same options always give the same map, byte for byte: positions,
// anchors, bandwidths, labels and queries come from the node and link indexes
// and a seeded PRNG, never from Math.random or the clock. The Jest budgets
// (src/WeathermapPanel.scale.test.tsx) build their maps with largeMap(), and
// the browser measurements load dashboards written by the CLI below, so a
// number in website/docs/performance.md can be reproduced from its command.
//
//   node scripts/perf/large-map.js --nodes 1000 --links 2000 > map.json
//   node scripts/perf/large-map.js --nodes 500 --links 1000 --dashboard \
//     --datasource wm-perf-testdata --range 30d --timeline --animation > dash.json
//
// Nodes sit on a grid and links join grid neighbours: right, down, then the
// two diagonals, in a fixed order until the link count is reached, so every
// link is short and the map looks like a dense real topology rather than a
// hairball. Link i reads series `link <2i>` (A side) and `link <2i+1>` (Z
// side); node i reads `node <i>` for its status. The dashboard's TestData
// random walks are named so: Grafana names a series with one label by its
// field name and the label's value, and TestData puts the series index in a
// label (`$seriesIndex`) but not in an alias.

const CURRENT_VERSION = 14;

// mulberry32: tiny, fast and the same on every engine.
const prng = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const ANCHOR = { Center: 0, Top: 1, Bottom: 2, Left: 3, Right: 4 };
const BANDWIDTHS = [1e9, 10e9, 40e9, 100e9];
// src/types.ts LINK_TYPES (#268), in the same order.
const LINK_TYPES = ['network', 'fiber', 'copper', 'power', 'management', 'storage', 'logical', 'custom'];
const GRID_X = 120;
const GRID_Y = 80;

/** The name of series `index` of a kind ('link' or 'node'), as Grafana shows it. */
const seriesName = (kind, index) => `${kind} ${index}`;

const emptyAnchors = () => ({
  0: { numLinks: 0, numFilledLinks: 0 },
  1: { numLinks: 0, numFilledLinks: 0 },
  2: { numLinks: 0, numFilledLinks: 0 },
  3: { numLinks: 0, numFilledLinks: 0 },
  4: { numLinks: 0, numFilledLinks: 0 },
});

/**
 * A map of `nodes` nodes and `links` links (at most about 4 per node).
 *
 * Options: seed, zones (a zone per block of 25 nodes when true), animation,
 * timeline, statusQueries and tooltipMetrics (both on by default), portLabels,
 * and the 1.8.3 link features: linkTypes (each link one of the eight types in
 * turn, with its marker), linkNames, and minLabelSize (Minimum Label Size in
 * screen pixels, #545; a big map fitted to a panel is drawn small, so its
 * labels grow).
 */
function largeMap(opts = {}) {
  const {
    nodes: nodeCount = 500,
    links: linkCount = nodeCount * 2,
    seed = 561,
    zones = false,
    animation = false,
    timeline = false,
    statusQueries = true,
    tooltipMetrics = true,
    portLabels = false,
    linkTypes = false,
    linkNames = false,
    minLabelSize,
  } = opts;
  const rand = prng(seed);
  const cols = Math.max(1, Math.ceil(Math.sqrt(nodeCount * 1.6)));
  const rows = Math.ceil(nodeCount / cols);
  const pad = (i) => String(i).padStart(4, '0');

  const nodes = Array.from({ length: nodeCount }, (_, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const node = {
      id: `n-${pad(i)}`,
      position: [60 + col * GRID_X, 40 + row * GRID_Y],
      label: `R${pad(i)}`,
      showLabel: true,
      anchors: emptyAnchors(),
      useConstantSpacing: false,
      compactVerticalLinks: false,
      padding: { vertical: 4, horizontal: 8 },
      colors: { font: '#ffffff', background: '#22252b', border: '#5794F2', statusDown: '#F2495C' },
      nodeIcon: {
        src: '',
        name: '',
        size: { width: 0, height: 0 },
        padding: { vertical: 0, horizontal: 0 },
        drawInside: false,
      },
      isConnection: false,
    };
    if (statusQueries) {
      node.statusQuery = seriesName('node', i);
    }
    if (tooltipMetrics) {
      node.tooltipMetrics = [{ label: 'Status', query: seriesName('node', i), units: 'none' }];
    }
    return node;
  });

  // Grid neighbours in a fixed order: every right edge, then every down edge,
  // then the diagonals. [from, to, anchorFrom, anchorTo].
  const candidates = [];
  const at = (c, r) => (c >= 0 && c < cols && r >= 0 && r < rows && r * cols + c < nodeCount ? r * cols + c : -1);
  const passes = [
    [1, 0, ANCHOR.Right, ANCHOR.Left],
    [0, 1, ANCHOR.Bottom, ANCHOR.Top],
    [1, 1, ANCHOR.Bottom, ANCHOR.Top],
    [-1, 1, ANCHOR.Bottom, ANCHOR.Top],
  ];
  for (const [dc, dr, aA, aZ] of passes) {
    for (let i = 0; i < nodeCount; i++) {
      const j = at((i % cols) + dc, Math.floor(i / cols) + dr);
      if (j >= 0) {
        candidates.push([i, j, aA, aZ]);
      }
    }
  }
  if (linkCount > candidates.length) {
    throw new Error(`${nodeCount} nodes take at most ${candidates.length} links, not ${linkCount}`);
  }

  const links = candidates.slice(0, linkCount).map(([a, z, aA, aZ], i) => {
    nodes[a].anchors[aA].numLinks++;
    nodes[z].anchors[aZ].numLinks++;
    const bandwidth = BANDWIDTHS[Math.floor(rand() * BANDWIDTHS.length)];
    const link = {
      id: `l-${pad(i)}`,
      nodes: [{ id: nodes[a].id }, { id: nodes[z].id }],
      sides: {
        A: { bandwidth, query: seriesName('link', 2 * i), labelOffset: 55, anchor: aA, dashboardLink: '' },
        Z: { bandwidth, query: seriesName('link', 2 * i + 1), labelOffset: 55, anchor: aZ, dashboardLink: '' },
      },
      units: 'bps',
      arrows: { width: 6, height: 8, offset: 2 },
      stroke: 4,
      showThroughputPercentage: false,
    };
    if (portLabels) {
      link.sides.A.portLabel = `et-0/0/${i % 48}`;
      link.sides.Z.portLabel = `et-0/1/${i % 48}`;
    }
    if (linkTypes) {
      link.type = LINK_TYPES[i % LINK_TYPES.length];
    }
    if (linkNames) {
      link.name = `Circuit ${pad(i)}`;
    }
    return link;
  });
  // A link stores copies of its two nodes, as the editor saves them.
  for (const link of links) {
    link.nodes = link.nodes.map(({ id }) => structuredClone(nodes[Number(id.slice(2))]));
  }

  const width = 120 + cols * GRID_X;
  const height = 80 + rows * GRID_Y;
  const wm = {
    version: CURRENT_VERSION,
    id: `perf-${nodeCount}-${linkCount}-${seed}`,
    nodes,
    links,
    scale: [
      { percent: 0, color: '#37872D' },
      { percent: 30, color: '#73BF69' },
      { percent: 60, color: '#FADE2A' },
      { percent: 80, color: '#FF9830' },
      { percent: 95, color: '#F2495C' },
    ],
    settings: {
      link: {
        spacing: { horizontal: 10, vertical: 5 },
        stroke: { color: 'rgba(204, 204, 220, 0.16)' },
        label: { background: '#181b1f', border: 'rgba(204, 204, 220, 0.25)', font: 'rgb(204, 204, 220)' },
        showAllWithPercentage: false,
        valueMappingMode: 'last',
        defaultUnits: 'bps',
        linkDecimals: 1,
        timeline: { enabled: timeline },
      },
      fontSizing: { node: 10, link: 8 },
      colorScaleMode: 'percent',
      panel: {
        backgroundColor: '#111217',
        showTimestamp: true,
        panelSize: { width, height },
        zoomScale: 0,
        offset: { x: 0, y: 0 },
        grid: { enabled: false, size: 10, guidesEnabled: false },
      },
      tooltip: {
        fontSize: 10,
        textColor: 'white',
        backgroundColor: 'black',
        inboundColor: '#00cf00',
        outboundColor: '#fade2a',
        scaleToBandwidth: true,
      },
      scale: {
        position: { x: 0, y: 0 },
        size: { width: 60, height: 220 },
        title: 'Utilization',
        fontSizing: { title: 14, threshold: 11 },
      },
      animation: { enabled: animation, respectReducedMotion: false, maxAnimatedLinks: 100, pauseInEditMode: true },
    },
  };
  if (minLabelSize !== undefined) {
    wm.settings.fontSizing.minOnScreen = minLabelSize;
  }
  if (zones) {
    // One fit zone per 5 x 5 block of the grid.
    const blocks = new Map();
    nodes.forEach((n, i) => {
      const key = `${Math.floor((i % cols) / 5)}-${Math.floor(Math.floor(i / cols) / 5)}`;
      blocks.set(key, [...(blocks.get(key) ?? []), n.id]);
    });
    wm.zones = Array.from(blocks.entries()).map(([key, nodeIds], i) => ({
      id: `z-${pad(i)}`,
      label: `Site ${key}`,
      nodes: nodeIds,
      showStatus: statusQueries,
    }));
  }
  return wm;
}

const DURATIONS = { h: 3600e3, d: 86400e3, m: 60e3 };

/** A Grafana dashboard with one weathermap panel bound to TestData random walks. */
function largeMapDashboard(opts = {}) {
  const { datasource = 'wm-perf-testdata', range = '1h', refresh = '', wide = false, uid, title } = opts;
  const wm = largeMap(opts);
  const ds = { type: 'grafana-testdata-datasource', uid: datasource };
  const linkSeries = wm.links.length * 2;
  const walk = (refId, kind, seriesCount, extra = {}) => ({
    refId,
    datasource: ds,
    scenarioId: 'random_walk',
    seriesCount,
    alias: kind,
    labels: 'i=$seriesIndex',
    min: 0,
    max: 100e9,
    startValue: 1e9,
    spread: 5e8,
    ...extra,
  });
  const targets = [walk('A', 'link', linkSeries)];
  if (opts.statusQueries !== false) {
    targets.push(walk('B', 'node', wm.nodes.length, { min: 0, max: 2, startValue: 1.5, spread: 0.05 }));
  }
  const unit = range.slice(-1);
  if (!DURATIONS[unit]) {
    throw new Error(`--range takes <n>h, <n>d or <n>m, not ${range}`);
  }
  return {
    uid: uid ?? `wm-perf-${wm.nodes.length}-${wm.links.length}${wide ? '-wide' : ''}`,
    title: title ?? `WM Perf ${wm.nodes.length} nodes / ${wm.links.length} links${wide ? ' (wide frame)' : ''}`,
    schemaVersion: 39,
    refresh,
    time: { from: `now-${range}`, to: 'now' },
    panels: [
      {
        id: 1,
        type: 'tamirsuliman-weathermap-panel',
        title: 'Scale',
        gridPos: { h: 24, w: 24, x: 0, y: 0 },
        datasource: ds,
        maxDataPoints: opts.maxDataPoints ?? 300,
        targets,
        // Grafana joins every series into one wide frame: thousands of
        // fields in a single DataFrame, as an Infinity or SQL table gives.
        transformations: wide ? [{ id: 'joinByField', options: { mode: 'outer' } }] : [],
        options: { weathermap: wm },
      },
    ],
  };
}

module.exports = { largeMap, largeMapDashboard, prng, seriesName };

if (require.main === module) {
  const args = process.argv.slice(2);
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    const key = args[i].replace(/^--/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const next = args[i + 1];
    if (next === undefined || next.startsWith('--')) {
      opts[key] = !key.startsWith('no');
    } else {
      opts[key] = /^\d+$/.test(next) ? Number(next) : next;
      i++;
    }
  }
  if (opts.noStatus) {
    opts.statusQueries = false;
  }
  const out = opts.dashboard ? largeMapDashboard(opts) : largeMap(opts);
  process.stdout.write(JSON.stringify(out, null, opts.pretty ? 2 : 0) + '\n');
}
