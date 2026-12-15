#!/usr/bin/env node
/*
 * Generates testing/grafana/dashboards/wm-sfp-dom.json: the data-center and
 * campus optics demo (#468). Two core switches uplink three leaves over
 * 10GBASE-SR and reach two campus buildings and a DR site over 10GBASE-LR,
 * -ER and -ZR. Every fiber link is colored and labelled by the receive margin
 * at each end (Rx power minus the optic's own DOM low-warning threshold, its
 * rated sensitivity), so one color scale fits every optic type. The link
 * status comes from the DOM low-alarm threshold: below it on either end
 * (loss of signal included) the link reads DOWN. Rx and Tx power, the DOM
 * thresholds, laser bias and module temperature are in the tooltip.
 *
 * Fed by simulateSFP in testing/exporter/sim/sfp.js (wm_sfp_rx_dbm,
 * wm_sfp_tx_dbm, wm_sfp_bias_ma, wm_sfp_temp_c, wm_sfp_rx_low_warn_dbm,
 * wm_sfp_rx_low_alarm_dbm). Panel and link defaults come from the animated
 * traffic demo, so run generate-animated-dashboard.py first if that changes.
 *
 * Usage: node testing/scripts/generate-sfp-dom-demo.js
 */
const fs = require('fs');
const path = require('path');

const DASH_DIR = path.join(__dirname, '..', 'grafana', 'dashboards');
const tmpl = JSON.parse(fs.readFileSync(path.join(DASH_DIR, 'wm-animated-traffic.json'), 'utf8'));
const panelT = tmpl.panels[0];
const wmT = panelT.options.weathermap;
const nodeT = wmT.nodes[0];
const linkT = wmT.links[0];
const ICON = 'public/plugins/tamirsuliman-weathermap-panel/icons/';
const clone = (o) => JSON.parse(JSON.stringify(o));

// label (the exporter's device name), icon, x, y
const N = [
  ['BLDG-A', 'cisco/layer-3-switch', 170, 110],
  ['DR-SITE', 'cisco/generic-building', 625, 110],
  ['BLDG-B', 'cisco/layer-3-switch', 1080, 110],
  ['CORE-1', 'cisco/nexus-7000', 330, 390],
  ['CORE-2', 'cisco/nexus-7000', 920, 390],
  ['LEAF-1', 'cisco/nexus-5000', 170, 730],
  ['LEAF-2', 'cisco/nexus-5000', 625, 730],
  ['LEAF-3', 'cisco/nexus-5000', 1080, 730],
];

// A (core side), Z. Matches sfpLinks in testing/exporter/sim/sfp.js, plus the
// LEAF-1/LEAF-2 MLAG peer link, a passive DAC with no DOM.
const L = [
  ['CORE-1', 'BLDG-A'],
  ['CORE-1', 'DR-SITE'],
  ['CORE-2', 'BLDG-B'],
  ['CORE-1', 'LEAF-1'],
  ['CORE-1', 'LEAF-2'],
  ['CORE-1', 'LEAF-3'],
  ['CORE-2', 'LEAF-1'],
  ['CORE-2', 'LEAF-2'],
  ['CORE-2', 'LEAF-3'],
  ['LEAF-1', 'LEAF-2', { dac: true }],
];

const id = (label) => label.toLowerCase();

const nodes = N.map(([label, icon, x, y]) => {
  const n = clone(nodeT);
  Object.assign(n, { id: `node-${id(label)}`, label, position: [x, y] });
  for (const k of Object.keys(n.anchors)) {
    n.anchors[k] = { numLinks: 0, numFilledLinks: 0 };
  }
  n.nodeIcon = { ...n.nodeIcon, src: `${ICON}${icon}.svg`, name: icon, size: { width: 46, height: 34 } };
  delete n.tooltipMetrics;
  delete n.statusQuery;
  delete n.nodeStatusColorTarget;
  return n;
});
const byId = Object.fromEntries(nodes.map((n) => [n.id.slice(5), n]));

const links = L.map(([a, z, opts = {}]) => {
  const link = `${id(a)}<->${id(z)}`;
  const l = clone(linkT);
  l.id = `link-${link}`;
  // Each side is one transceiver: side A carries the light A sends, so its
  // value is the margin at Z's receiver; side Z the margin at A's.
  l.sides.A = { ...l.sides.A, query: `MARGIN ${link} ${z}`, bandwidth: 0, anchor: 0, directionLabel: `at ${z}` };
  l.sides.Z = { ...l.sides.Z, query: `MARGIN ${link} ${a}`, bandwidth: 0, anchor: 0, directionLabel: `at ${a}` };
  delete l.sides.A.portLabel;
  delete l.sides.Z.portLabel;
  l.units = 'dB';
  l.stroke = 5;
  if (opts.dac) {
    // Copper has no optics to monitor: no DOM series, so the link reads n/a,
    // and no status query, since no reading is not a fault.
    l.tooltipMetrics = [];
    delete l.statusQuery;
  } else {
    // The worst of each reading over the window: the panel's Value Display
    // Mode (Min) for power, and a per-metric Max for bias and temperature,
    // whose worst is the highest reading.
    l.tooltipMetrics = [
      ['Rx power (min)', 'RX', 'dBm'],
      ['Rx low warning (DOM)', 'WARN', 'dBm'],
      ['Rx low alarm (DOM)', 'ALARM', 'dBm'],
      ['Tx power (min)', 'TX', 'dBm'],
      ['Laser bias (max)', 'BIAS', 'mamp', 'max'],
      ['Temperature (max)', 'TEMP', 'celsius', 'max'],
    ].map(([label, key, units, mode]) => ({
      label,
      queryA: `${key} ${link} ${z}`,
      queryZ: `${key} ${link} ${a}`,
      units,
      ...(mode ? { valueMappingMode: mode } : {}),
    }));
    l.statusQuery = `DOM ${link}`;
    l.statusDownColor = '#F2495C';
  }
  byId[id(a)].anchors['0'].numLinks++;
  byId[id(z)].anchors['0'].numLinks++;
  return l;
});
// Embed the final node objects (anchor counts included) in each link.
for (const l of links) {
  const [a, z] = l.id.slice(5).split('<->');
  l.nodes = [byId[a], byId[z]];
}

const panel = clone(panelT);
panel.title = 'DC and campus optics: Rx margin over the DOM low-warning threshold (dB), worst over the window';
panel.gridPos = { h: 26, w: 24, x: 0, y: 0 };
const range = { instant: false, range: true };
// Value Display Mode = Min (below) takes the lowest margin of each receiver,
// the lowest Rx and Tx power, and the lowest status, so a link that lost its
// light reads DOWN until the event leaves the window. Laser bias and
// temperature override it with Max in their tooltip metrics.
panel.targets = [
  { expr: 'wm_sfp_rx_dbm - wm_sfp_rx_low_warn_dbm', legendFormat: 'MARGIN {{link}} {{device}}' },
  { expr: 'min by (link) (wm_sfp_rx_dbm > bool wm_sfp_rx_low_alarm_dbm)', legendFormat: 'DOM {{link}}' },
  { expr: 'wm_sfp_rx_dbm', legendFormat: 'RX {{link}} {{device}}' },
  { expr: 'wm_sfp_rx_low_warn_dbm', legendFormat: 'WARN {{link}} {{device}}' },
  { expr: 'wm_sfp_rx_low_alarm_dbm', legendFormat: 'ALARM {{link}} {{device}}' },
  { expr: 'wm_sfp_tx_dbm', legendFormat: 'TX {{link}} {{device}}' },
  { expr: 'wm_sfp_bias_ma', legendFormat: 'BIAS {{link}} {{device}}' },
  { expr: 'wm_sfp_temp_c', legendFormat: 'TEMP {{link}} {{device}}' },
].map((t, i) => ({
  ...panelT.targets[0],
  refId: String.fromCharCode(65 + i),
  ...range,
  ...t,
}));

const wm = panel.options.weathermap;
wm.id = 'wm-sfp-dom';
wm.nodes = nodes;
wm.links = links;
// Receive margin over the optic's rated sensitivity (its DOM low-warning
// threshold): below 0 dB the receiver is in DOM warning and errors are
// likely, 0 to 3 dB leaves no room for a dirty connector or another patch
// panel, and 3 dB or more is healthy.
wm.scale = [
  { percent: -100, color: '#F2495C' },
  { percent: 0, color: '#FF9830' },
  { percent: 3, color: '#73BF69' },
];
wm.settings.colorScaleMode = 'value';
wm.settings.link = {
  ...wm.settings.link,
  signedValues: true,
  defaultUnits: 'dB',
  linkDecimals: 1,
  valueMappingMode: 'min',
  // Scrub the window to watch the connector degrade and the fiber get pulled.
  timeline: { enabled: true },
};
// Animation stays on for the down-link treatment (✕ badges and DOWN). With no
// bandwidth there is no utilization, so no dots move, and the legend that
// explains them is off.
wm.settings.animation = { ...wm.settings.animation, enabled: true, showLegend: false };
wm.settings.panel = { ...wm.settings.panel, panelSize: { width: 1250, height: 870 } };
delete wm.settings.panel.backgroundImage;
wm.settings.scale = {
  ...wm.settings.scale,
  title: 'Rx margin',
  scaleUnit: 'dB',
  position: { x: 2, y: 36 },
  // Narrow and short enough to stay left of the CORE-1 value labels on a
  // 900 px browser, where the map is drawn the panel's full width (#722).
  size: { width: 30, height: 90 },
};

const dash = {
  ...tmpl,
  uid: 'wm-sfp-dom',
  title: 'SFP DOM Demo — DC and campus optics (Rx margin, DOM alarms, LOS)',
  description:
    "Two core switches, three leaves on 10GBASE-SR, and campus and DR links on 10GBASE-LR, -ER and -ZR. Each link is colored and labelled by the worst receive margin at each end over the window: Rx power minus the optic's own DOM low-warning threshold, so one scale fits every optic (Value Display Mode = Min). A link goes DOWN when either end falls below its DOM low-alarm threshold. The tooltip has Rx and Tx power, the DOM thresholds, laser bias and temperature. Every hour: a dirty connector takes CORE-2 to BLDG-B below its warning threshold over 45 minutes, CORE-2 to LEAF-3 loses signal for 2 minutes at minute 40, and LEAF-2 runs hot after a fan failure. The LEAF-1/LEAF-2 peer link is a copper DAC with no DOM, so it reads n/a.",
  tags: ['weathermap', 'demo', 'optical', 'sfp', 'dom', 'dbm'],
  time: { from: 'now-30m', to: 'now' },
  panels: [panel],
  version: 1,
};
delete dash.id;
fs.writeFileSync(path.join(DASH_DIR, 'wm-sfp-dom.json'), JSON.stringify(dash, null, 2) + '\n');
console.log(`wrote wm-sfp-dom.json: ${nodes.length} nodes, ${links.length} links`);
