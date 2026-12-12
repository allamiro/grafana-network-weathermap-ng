#!/usr/bin/env node
/*
 * Generates testing/grafana/dashboards/wm-optical-levels.json: an optical
 * level map. Each link is one fiber from the OLT to a unit, colored and
 * labelled by the unit's receive power in dBm (signed link values, #461).
 *
 * Fed by simulatePON in testing/exporter/sim/pon.js (wm_pon_rx_dbm,
 * wm_pon_onu_status). The home ONT's drop fiber is bent for 90 seconds every
 * 9 minutes: its level falls below the GPON B+ sensitivity and turns red.
 * Nodes and link defaults come from the FTTx demo, so run
 * generate-fttx-demo.js first if that changes.
 *
 * Usage: node testing/scripts/generate-optical-levels-demo.js
 */
const fs = require('fs');
const path = require('path');

const DASH_DIR = path.join(__dirname, '..', 'grafana', 'dashboards');
const tmpl = JSON.parse(fs.readFileSync(path.join(DASH_DIR, 'wm-fttx-pon.json'), 'utf8'));
const panelT = tmpl.panels[0];
const wmT = panelT.options.weathermap;
const clone = (o) => JSON.parse(JSON.stringify(o));
const nodeT = (id) => clone(wmT.nodes.find((n) => n.id === `node-${id}`));

// FTTx node id, label, x, y, unit name for status/Rx power
const N = [
  ['olt', 'OLT', 120, 300],
  ['splitter', 'Splitter 1:32', 380, 300],
  ['sbu', 'SBU (office)', 720, 90],
  ['cbu', 'CBU (cell site)', 720, 230],
  ['ont', 'ONT (home)', 720, 370],
  ['mxu', 'MxU (building)', 720, 510],
  ['vip-ont', 'ONT (VIP, P2P)', 380, 70],
  ['curb', 'Curb (P2P)', 380, 530],
];
// Every fiber starts at the OLT. Split fibers pass through the splitter, so
// the light's whole path is drawn and each branch carries its own reading.
// [unit node, unit name in the metrics, through the splitter]
const L = [
  ['sbu', 'SBU', true],
  ['cbu', 'CBU', true],
  ['ont', 'ONT-H', true],
  ['mxu', 'MXU', true],
  ['vip-ont', 'VIP-ONT', false],
  ['curb', 'CURB', false],
];

const nodes = N.map(([id, label, x, y]) => {
  const n = nodeT(id);
  Object.assign(n, { label, position: [x, y] });
  for (const k of Object.keys(n.anchors)) {
    n.anchors[k] = { numLinks: 0, numFilledLinks: 0 };
  }
  return n;
});
const byId = Object.fromEntries(nodes.map((n) => [n.id.slice(5), n]));

const linkT = wmT.links.find((l) => l.id === 'link-splitter<->sbu');
const links = L.map(([id, unit, split]) => {
  const l = clone(linkT);
  l.id = `link-olt-${id}`;
  l.singleDirection = true;
  l.showThroughputPercentage = false;
  l.stroke = 5;
  l.units = 'dBm';
  delete l.statusQuery;
  delete l.tooltipMetrics;
  l.sides.A = {
    ...l.sides.A,
    query: `RX ${unit}`,
    bandwidth: 0,
    bandwidthQuery: undefined,
    anchor: 0,
    directionLabel: 'Rx at unit',
    // Near the unit, on its own branch rather than on the shared feeder.
    labelOffset: split ? 150 : 100,
  };
  delete l.sides.A.portLabel;
  delete l.sides.A.portLabelDistance;
  l.sides.Z = { ...l.sides.Z, query: undefined, bandwidth: 0, bandwidthQuery: undefined, anchor: 0 };
  delete l.sides.Z.portLabel;
  delete l.sides.Z.portLabelDistance;
  delete l.sides.Z.directionLabel;
  if (split) {
    const [sx, sy] = byId.splitter.position;
    l.waypoints = [{ x: sx, y: sy }];
  } else {
    delete l.waypoints;
  }
  byId.olt.anchors['0'].numLinks++;
  byId[id].anchors['0'].numLinks++;
  l.nodes = [byId.olt, byId[id]];
  return l;
});

const panel = clone(panelT);
panel.title = 'Optical levels (dBm): receive power on every fiber';
panel.gridPos = { h: 22, w: 24, x: 0, y: 0 };
panel.targets = [
  { expr: 'wm_pon_rx_dbm', legendFormat: 'RX {{onu}}' },
  { expr: 'wm_pon_onu_status', legendFormat: 'STATUS {{onu}}' },
].map((t, i) => ({ ...panelT.targets[0], refId: String.fromCharCode(65 + i), ...t }));

const wm = panel.options.weathermap;
wm.id = 'wm-optical-levels';
wm.nodes = nodes;
wm.links = links;
// GPON class B+ receivers: sensitivity about -28 dBm, overload about -8 dBm.
wm.scale = [
  { percent: -100, color: '#F2495C' },
  { percent: -28, color: '#FF9830' },
  { percent: -25, color: '#73BF69' },
  { percent: -8, color: '#A352CC' },
];
wm.settings.colorScaleMode = 'value';
wm.settings.link = { ...wm.settings.link, signedValues: true, defaultUnits: 'dBm', linkDecimals: 1 };
wm.settings.animation = { ...wm.settings.animation, enabled: false };
wm.settings.scale = {
  ...wm.settings.scale,
  title: 'Rx power',
  scaleUnit: 'dBm',
  position: { x: 1, y: 2 },
  size: { width: 40, height: 140 },
};
wm.settings.panel = { ...wm.settings.panel, panelSize: { width: 900, height: 620 } };
delete wm.settings.panel.backgroundImage;
// The FTTx demo's zones (#530) group nodes this map doesn't have.
delete wm.zones;

const dash = {
  ...tmpl,
  uid: 'wm-optical-levels',
  title: 'Optical Demo — Receive power levels (dBm)',
  description:
    'Signed link values (#461): every fiber from the OLT is colored and labelled by the receive power at its unit, in dBm. Red is below the GPON B+ sensitivity, orange is marginal, green is normal and purple is too hot. The home ONT drop fiber is bent for 90 seconds every 9 minutes and drops to about -31.5 dBm.',
  tags: ['weathermap', 'demo', 'optical', 'pon', 'dbm'],
  panels: [panel],
  version: 1,
};
delete dash.id;
fs.writeFileSync(path.join(DASH_DIR, 'wm-optical-levels.json'), JSON.stringify(dash, null, 2) + '\n');
console.log(`wrote wm-optical-levels.json: ${nodes.length} nodes, ${links.length} links`);
