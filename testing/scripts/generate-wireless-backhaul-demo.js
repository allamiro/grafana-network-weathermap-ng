#!/usr/bin/env node
/*
 * Generates testing/grafana/dashboards/wm-wireless-backhaul.json: the
 * microwave backhaul demo (#468). A fiber hub site feeds five licensed
 * point-to-point radio hops (11, 15, 18 and 23 GHz, and an 80 GHz E-band hop)
 * to cell sites. Every hop is colored and labelled by the received signal
 * level (RSL, the radio's RSSI) at each end, with SNR, the adaptive
 * modulation, the air capacity and the far end's ATPC transmit power in the
 * tooltip, and loss of frame sync as the link status. A rain cell crosses the
 * south-east of the network every hour; scrub the timeline to watch it.
 *
 * Fed by simulateMicrowave in testing/exporter/sim/microwave.js (wm_mw_rsl_dbm,
 * wm_mw_snr_db, wm_mw_modulation_qam, wm_mw_capacity_mbps, wm_mw_tx_dbm,
 * wm_mw_link_status). Panel and link defaults come from the animated traffic
 * demo, so run generate-animated-dashboard.py first if that changes.
 *
 * Usage: node testing/scripts/generate-wireless-backhaul-demo.js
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
  ['HUB', 'cisco/generic-building', 200, 435],
  ['TOWER-1', 'networking/radio-tower', 620, 230],
  ['SITE-B', 'networking/radio-tower', 1060, 110],
  ['SITE-E', 'networking/radio-tower', 1060, 360],
  ['SITE-C', 'networking/radio-tower', 620, 660],
  ['SITE-D', 'networking/radio-tower', 1060, 760],
];

// A (hub side), Z, and the band, shown as the hop's port label at Z. Matches
// mwHops in testing/exporter/sim/microwave.js.
const L = [
  ['HUB', 'TOWER-1', '11 GHz'],
  ['TOWER-1', 'SITE-B', '18 GHz'],
  ['TOWER-1', 'SITE-E', '15 GHz'],
  ['HUB', 'SITE-C', '23 GHz'],
  ['SITE-C', 'SITE-D', '80 GHz'],
];

const id = (label) => label.toLowerCase();

const nodes = N.map(([label, icon, x, y]) => {
  const n = clone(nodeT);
  Object.assign(n, { id: `node-${id(label)}`, label, position: [x, y] });
  for (const k of Object.keys(n.anchors)) {
    n.anchors[k] = { numLinks: 0, numFilledLinks: 0 };
  }
  n.nodeIcon = { ...n.nodeIcon, src: `${ICON}${icon}.svg`, name: icon, size: { width: 40, height: 40 } };
  delete n.tooltipMetrics;
  delete n.statusQuery;
  delete n.nodeStatusColorTarget;
  return n;
});
const byId = Object.fromEntries(nodes.map((n) => [n.id.slice(5), n]));

const links = L.map(([a, z, band]) => {
  const link = `${id(a)}<->${id(z)}`;
  const l = clone(linkT);
  l.id = `link-${link}`;
  // Side A is what A sends, received at Z; side Z what Z sends, received at A.
  l.sides.A = { ...l.sides.A, query: `RSL ${link} ${z}`, bandwidth: 0, anchor: 0, directionLabel: `at ${z}` };
  l.sides.Z = { ...l.sides.Z, query: `RSL ${link} ${a}`, bandwidth: 0, anchor: 0, directionLabel: `at ${a}` };
  // The band names the hop, once, at the far end: the hub and TOWER-1 have
  // two hops leaving them, whose labels would crowd each other.
  delete l.sides.A.portLabel;
  l.sides.Z.portLabel = band;
  l.sides.Z.portLabelDistance = 10;
  l.units = 'dBm';
  l.stroke = 5;
  // The worst of each reading over the window: the panel's Value Display Mode
  // (Min) for SNR, modulation and capacity, and a per-metric Max for the ATPC
  // transmit power, whose worst is the highest.
  l.tooltipMetrics = [
    ['SNR (min)', 'SNR', 'dB'],
    ['Modulation (min)', 'MOD', 'suffix:QAM'],
    ['Air capacity (min)', 'CAP', 'suffix:Mb/s'],
    ['Far-end Tx power (max)', 'TX', 'dBm', 'max'],
  ].map(([label, key, units, mode]) => ({
    label,
    queryA: `${key} ${link} ${z}`,
    queryZ: `${key} ${link} ${a}`,
    units,
    ...(mode ? { valueMappingMode: mode } : {}),
  }));
  l.statusQuery = `SYNC ${link}`;
  l.statusDownColor = '#F2495C';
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
panel.title = 'Microwave backhaul: received signal level per hop (dBm), worst over the window';
panel.gridPos = { h: 26, w: 24, x: 0, y: 0 };
// Value Display Mode = Min (below) takes the lowest RSL, SNR, modulation and
// capacity of each receiver, and the lowest status, so a hop that lost frame
// sync reads DOWN until the event leaves the window.
panel.targets = [
  { expr: 'wm_mw_rsl_dbm', legendFormat: 'RSL {{link}} {{device}}' },
  { expr: 'wm_mw_link_status', legendFormat: 'SYNC {{link}}' },
  { expr: 'wm_mw_snr_db', legendFormat: 'SNR {{link}} {{device}}' },
  { expr: 'wm_mw_modulation_qam', legendFormat: 'MOD {{link}} {{device}}' },
  { expr: 'wm_mw_capacity_mbps', legendFormat: 'CAP {{link}} {{device}}' },
  { expr: 'wm_mw_tx_dbm', legendFormat: 'TX {{link}} {{device}}' },
].map((t, i) => ({
  ...panelT.targets[0],
  refId: String.fromCharCode(65 + i),
  instant: false,
  range: true,
  ...t,
}));

const wm = panel.options.weathermap;
wm.id = 'wm-wireless-backhaul';
wm.nodes = nodes;
wm.links = links;
// RSL bands for these radios: 4096QAM needs 38 dB SNR, and a 56 MHz
// channel's noise floor is -90.5 dBm (sim/microwave.js), so at -52.5 dBm and above
// the hop holds 4096QAM; -75 to -52.5 dBm the modulation has stepped down; below -75 dBm the hop is
// near the bottom of its ladder and about to lose frame sync; -30 dBm and
// above overloads the receiver (a short hop needs less power).
wm.scale = [
  { percent: -100, color: '#F2495C' },
  { percent: -75, color: '#FF9830' },
  { percent: -52.5, color: '#73BF69' },
  { percent: -30, color: '#A352CC' },
];
wm.settings.colorScaleMode = 'value';
wm.settings.link = {
  ...wm.settings.link,
  signedValues: true,
  defaultUnits: 'dBm',
  // Radios report whole dB in practice, and a QAM order or Mb/s figure with a
  // decimal place would read oddly.
  linkDecimals: 0,
  valueMappingMode: 'min',
  // Scrub the window to watch the rain cell cross the network.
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
  title: 'RSL',
  scaleUnit: 'dBm',
  position: { x: 3, y: 66 },
  size: { width: 40, height: 140 },
};

const dash = {
  ...tmpl,
  uid: 'wm-wireless-backhaul',
  title: 'Wireless Demo — Microwave backhaul (RSL, SNR, rain fade)',
  description:
    'A fiber hub feeding five licensed microwave hops to cell sites (11, 15, 18 and 23 GHz, and 80 GHz E-band). Each hop is colored and labelled by the worst received signal level (RSL) at each end over the window (Value Display Mode = Min); the tooltip has the worst SNR, adaptive modulation and air capacity, and the highest ATPC transmit power. Every hour a rain cell crosses the south-east: the E-band hop SITE-C to SITE-D steps down from 1024QAM to QPSK and loses frame sync for about 2 minutes, HUB to SITE-C is held by ATPC, and TOWER-1 to SITE-B steps down to 256QAM. TOWER-1 to SITE-E is misaligned and never gets past 256QAM. Scrub the timeline to watch the rain cell pass.',
  tags: ['weathermap', 'demo', 'wireless', 'microwave', 'dbm'],
  time: { from: 'now-30m', to: 'now' },
  panels: [panel],
  version: 1,
};
delete dash.id;
fs.writeFileSync(path.join(DASH_DIR, 'wm-wireless-backhaul.json'), JSON.stringify(dash, null, 2) + '\n');
console.log(`wrote wm-wireless-backhaul.json: ${nodes.length} nodes, ${links.length} links`);
