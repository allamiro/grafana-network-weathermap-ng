#!/usr/bin/env node
/*
 * Generates testing/grafana/dashboards/wm-fttx-pon.json: the FTTx access
 * network demo (#468), laid out after the PON application diagram in OptCore's
 * "Passive Optical Network (PON) Knowledge Introduction"
 * (https://www.optcore.net/passive-optical-network-knowledge-introduction/).
 *
 * Fed by simulatePON in testing/exporter/sim/pon.js (wm_pon_bps,
 * wm_pon_link_status, wm_pon_rx_dbm, wm_pon_onu_status). Each access scenario
 * is a zone (#530): a dashed box the panel draws around the scenario's nodes,
 * which turns red with a ✕ when one of its units or links is down. (The
 * exporter's /pon.svg draws the same boxes as a background picture, the way
 * maps did before zones.) Panel and link defaults come from the animated
 * traffic demo, so run generate-animated-dashboard.py first if that changes.
 *
 * Usage: node testing/scripts/generate-fttx-demo.js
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

// id, label, icon, x, y, icon size [w, h], onu name for status/Rx power
const N = [
  // FTTO
  ['router', 'Router', 'cisco/router', 120, 85],
  ['pbx', 'PBX', 'cisco/pbx', 300, 85],
  ['switch', 'Switch', 'cisco/workgroup-switch', 120, 210],
  ['sbu', 'SBU', 'optical/onu', 300, 210, [40, 23], 'SBU'],
  // Base station access
  ['bts', 'BTS', 'cisco/radio-tower', 95, 355],
  ['nodeb', 'Node B', 'cisco/radio-tower', 95, 445],
  ['cbu', 'CBU', 'optical/onu', 275, 400, [40, 23], 'CBU'],
  // FTTH
  ['pc', 'PC', 'cisco/pc', 95, 600],
  ['phone', 'Phone', 'cisco/ip-phone', 95, 740],
  ['ont', 'ONT', 'optical/ont', 285, 585, [36, 36], 'ONT-H'],
  ['stb', 'STB', 'cisco/stb', 285, 765],
  // FTTB
  ['mxu', 'MxU', 'optical/mdu', 500, 625, [28, 37], 'MXU'],
  ['building', 'Building', 'cisco/generic-building', 500, 755],
  // FTTC
  ['curb', 'Curb', 'optical/mdu', 790, 575, [28, 37], 'CURB'],
  ['home-1', 'Subscriber', 'cisco/telecommuter-house', 715, 765],
  ['home-2', 'Subscriber', 'cisco/telecommuter-house', 870, 765],
  // Distribution and the OLT
  ['splitter', 'Splitter', 'optical/splitter', 540, 415],
  ['olt', 'OLT', 'optical/olt', 760, 415, [27, 39]],
  ['vip', 'VIP', 'cisco/generic-building', 590, 85],
  ['vip-ont', 'ONT', 'optical/onu', 660, 240, [40, 23], 'VIP-ONT'],
  // Upstream networks
  ['sdh', 'SDH', 'cisco/cloud', 980, 300, [56, 36]],
  ['psn', 'PSN', 'cisco/cloud', 980, 530, [56, 36]],
  ['plmn-1', 'PLMN', 'cisco/cloud', 1170, 190, [56, 36]],
  ['pstn', 'PSTN', 'cisco/cloud', 1170, 355, [56, 36]],
  ['internet', 'Internet', 'cisco/cloud', 1170, 470, [56, 36]],
  ['plmn-2', 'PLMN', 'cisco/cloud', 1170, 600, [56, 36]],
];

const GPON = [2.48832e9, 1.24416e9];
// [A, Z, capacity A->Z, capacity Z->A, port labels {A, Z}, extra]
const L = [
  ['olt', 'sdh', 155.52e6, 155.52e6, { A: 'E1/STM-1' }],
  ['olt', 'psn', 1e9, 1e9, { A: 'FE/GE' }],
  ['sdh', 'pstn', 155.52e6, 155.52e6],
  ['sdh', 'plmn-1', 155.52e6, 155.52e6],
  ['psn', 'internet', 10e9, 10e9],
  ['psn', 'plmn-2', 1e9, 1e9],
  ['olt', 'splitter', ...GPON, { A: 'GPON' }],
  ['splitter', 'sbu', ...GPON],
  ['splitter', 'cbu', ...GPON],
  ['splitter', 'ont', ...GPON],
  ['splitter', 'mxu', ...GPON],
  ['olt', 'vip-ont', 1e9, 1e9, { A: 'GE' }],
  ['olt', 'curb', 1e9, 1e9, { A: 'GE' }],
  ['sbu', 'router', 1e9, 1e9],
  ['sbu', 'pbx', 100e6, 100e6],
  ['sbu', 'switch', 1e9, 1e9],
  ['cbu', 'bts', 2.048e6, 2.048e6, { Z: 'E1' }],
  ['cbu', 'nodeb', 2.048e6, 2.048e6, { Z: 'E1' }],
  ['ont', 'pc', 1e9, 1e9],
  ['ont', 'phone', 100e6, 100e6],
  ['ont', 'stb', 100e6, 100e6],
  ['mxu', 'building', 1e9, 1e9],
  ['curb', 'home-1', 100e6, 100e6, { Z: 'VDSL2' }],
  ['curb', 'home-2', 100e6, 100e6, { Z: 'VDSL2' }],
  ['vip-ont', 'vip', 1e9, 1e9],
];

const nodes = N.map(([id, label, icon, x, y, size = [36, 36], onu]) => {
  const n = clone(nodeT);
  Object.assign(n, { id: `node-${id}`, label, position: [x, y] });
  for (const k of Object.keys(n.anchors)) {
    n.anchors[k] = { numLinks: 0, numFilledLinks: 0 };
  }
  n.nodeIcon = { ...n.nodeIcon, src: `${ICON}${icon}.svg`, name: icon, size: { width: size[0], height: size[1] } };
  delete n.tooltipMetrics;
  delete n.statusQuery;
  delete n.nodeStatusColorTarget;
  if (onu) {
    n.tooltipMetrics = [{ label: 'Rx power', query: `RX ${onu}`, units: 'dBm' }];
    n.statusQuery = `STATUS ${onu}`;
    n.nodeStatusColorTarget = 'both';
  }
  return n;
});
const byId = Object.fromEntries(nodes.map((n) => [n.id.slice(5), n]));

// Uplinks toward the core: A is still the network-side end, but the traffic
// leaving it (tx) is the subscribers' upstream (see setPon calls in sim/pon.js).
const CORE = new Set(['sdh', 'psn', 'pstn', 'plmn-1', 'plmn-2', 'internet']);

const links = L.map(([a, z, capA, capZ, ports = {}, extra = {}]) => {
  const name = `${a}<->${z}`;
  const [dirA, dirZ] = CORE.has(z) ? ['Upstream', 'Downstream'] : ['Downstream', 'Upstream'];
  const l = clone(linkT);
  l.id = `link-${name}`;
  l.sides.A = {
    ...l.sides.A,
    bandwidth: capA,
    query: `${name} tx`,
    anchor: 0,
    portLabel: ports.A || '',
    // Clear of the value label on the same side of the link.
    portLabelDistance: 10,
    directionLabel: dirA,
  };
  l.sides.Z = {
    ...l.sides.Z,
    bandwidth: capZ,
    query: `${name} rx`,
    anchor: 0,
    portLabel: ports.Z || '',
    portLabelDistance: 10,
    directionLabel: dirZ,
  };
  if (!ports.A) {
    delete l.sides.A.portLabel;
    delete l.sides.A.portLabelDistance;
  }
  if (!ports.Z) {
    delete l.sides.Z.portLabel;
    delete l.sides.Z.portLabelDistance;
  }
  delete l.tooltipMetrics;
  l.stroke = 4;
  l.statusQuery = `LINK ${name}`;
  Object.assign(l, extra);
  byId[a].anchors['0'].numLinks++;
  byId[z].anchors['0'].numLinks++;
  return l;
});
// Embed the final node objects (anchor counts included) in each link.
for (const l of links) {
  const [a, z] = l.id.slice(5).split('<->');
  l.nodes = [byId[a], byId[z]];
}

const panel = clone(panelT);
panel.title = 'FTTx access network (PON): traffic and optical levels';
panel.gridPos = { h: 26, w: 24, x: 0, y: 0 };
panel.targets = [
  { expr: 'wm_pon_bps', legendFormat: '{{link}} {{direction}}' },
  { expr: 'wm_pon_link_status', legendFormat: 'LINK {{link}}' },
  { expr: 'wm_pon_rx_dbm', legendFormat: 'RX {{onu}}' },
  { expr: 'wm_pon_onu_status', legendFormat: 'STATUS {{onu}}' },
].map((t, i) => ({
  ...panelT.targets[0],
  refId: String.fromCharCode(65 + i),
  ...t,
}));
const wm = panel.options.weathermap;
wm.id = 'wm-fttx-pon';
wm.nodes = nodes;
wm.links = links;
wm.settings.panel.panelSize = { width: 1250, height: 870 };
delete wm.settings.panel.backgroundImage;
// One fit zone per access scenario, in the reference diagram's places. The
// status roll-up shows which scenario a failure is in: the home ONT's fault
// (sim/pon.js) turns FTTH red. The down color is the nodes' own red.
const zone = (id, label, nodeIds, padding) => ({
  id: `zone-${id}`,
  label,
  nodes: nodeIds.map((n) => byId[n].id),
  padding,
  showStatus: true,
  statusDownColor: byId.ont.colors.statusDown,
});
// Paddings keep each box close to the reference layout without touching its
// neighbour, the canvas edge, a link's value label or the animation legend
// (bottom left, as the docs screenshot frames the panel).
wm.zones = [
  zone('ftto', 'FTTO', ['router', 'pbx', 'switch', 'sbu'], 28),
  zone('bsa', 'Base station access', ['bts', 'nodeb', 'cbu'], 24),
  zone('ftth', 'FTTH', ['pc', 'phone', 'ont', 'stb'], 20),
  zone('fttb', 'FTTB', ['mxu', 'building'], 34),
  zone('fttc', 'FTTC', ['curb', 'home-1', 'home-2'], 30),
];
wm.settings.scale = { ...wm.settings.scale, position: { x: 91, y: 76 }, size: { width: 50, height: 110 } };

const dash = {
  ...tmpl,
  uid: 'wm-fttx-pon',
  title: 'FTTx Demo — PON access network (animated)',
  tags: ['weathermap', 'demo', 'animation', 'optical', 'pon'],
  panels: [panel],
  version: 1,
};
delete dash.id;
fs.writeFileSync(path.join(DASH_DIR, 'wm-fttx-pon.json'), JSON.stringify(dash, null, 2) + '\n');
console.log(`wrote wm-fttx-pon.json: ${nodes.length} nodes, ${links.length} links`);
