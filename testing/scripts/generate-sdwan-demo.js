#!/usr/bin/env node
/*
 * Generates the SD-WAN overlay demo (#557), twice: with traffic animation
 * (testing/grafana/dashboards/wm-sdwan-overlay.json) and without
 * (wm-sdwan-overlay-static.json), so both render paths are exercised.
 *
 * A hub data centre (a core switch and two SD-WAN edges) and eight branches.
 * Each branch link to a transport (MPLS, INTERNET or LTE) is the branch's
 * circuit and its IPsec tunnel to the hub over it: colored by the circuit's
 * utilization, labelled with the tunnel's traffic each way, with the tunnel's
 * latency, jitter, loss and SLA class in the tooltip and its BFD state as the
 * link status. The hub's own circuits and LAN links carry the sum.
 *
 * Fed by simulateSDWAN in testing/exporter/sim/sdwan.js. Panel and link defaults
 * come from the animated traffic demo, so run generate-animated-dashboard.py
 * first if that changes.
 *
 * Usage: node testing/scripts/generate-sdwan-demo.js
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
const M = 1e6;
const G = 1e9;

// id (the exporter's name), label, icon, x, y
const N = [
  ['dc-edge-1', 'DC-EDGE-1', 'cisco/router', 110, 70],
  ['dc-core', 'DC-CORE', 'cisco/layer-3-switch', 110, 390],
  ['dc-edge-2', 'DC-EDGE-2', 'cisco/router', 110, 690],
  ['mpls', 'MPLS', 'networking/mpls', 750, 70],
  ['inet', 'INTERNET', 'networking/cloud', 690, 690],
  ['lte', 'LTE', 'cisco/radio-tower', 1110, 690],
  ['br-nyc', 'BR-NYC', 'cisco/branch-office', 330, 390],
  ['br-bos', 'BR-BOS', 'cisco/branch-office', 450, 390],
  ['br-phl', 'BR-PHL', 'cisco/branch-office', 570, 390],
  ['br-atl', 'BR-ATL', 'cisco/branch-office', 690, 390],
  ['br-chi', 'BR-CHI', 'cisco/branch-office', 810, 390],
  ['br-dal', 'BR-DAL', 'cisco/branch-office', 930, 390],
  ['br-sea', 'BR-SEA', 'cisco/branch-office', 1050, 390],
  ['br-phx', 'BR-PHX', 'cisco/branch-office', 1170, 390],
];

// The hub's LAN links and circuits: A (hub side), Z, capacity, the
// interfaces at each end, and waypoints. Matches the circuits in sim/sdwan.js.
const HUB = [
  ['dc-core', 'dc-edge-1', 10 * G, 'Eth1/1', 'Te0/0/0'],
  ['dc-core', 'dc-edge-2', 10 * G, 'Eth1/2', 'Te0/0/0'],
  ['dc-edge-1', 'mpls', 1 * G, 'Gi0/0/1', ''],
  ['dc-edge-2', 'inet', 2 * G, 'Gi0/0/1', ''],
  // Routed under the INTERNET cloud.
  [
    'dc-edge-2',
    'lte',
    1 * G,
    'Gi0/0/2',
    '',
    [
      { x: 230, y: 760 },
      { x: 1040, y: 760 },
    ],
  ],
];

// The tunnels: branch, transport, circuit rate to the branch and from it.
// Matches sdwanBranches in sim/sdwan.js.
const TUNNELS = [
  ['br-nyc', 'mpls', 200 * M, 200 * M],
  ['br-bos', 'mpls', 100 * M, 100 * M],
  ['br-phl', 'mpls', 100 * M, 100 * M],
  ['br-atl', 'mpls', 100 * M, 100 * M],
  ['br-chi', 'mpls', 200 * M, 200 * M],
  ['br-dal', 'mpls', 100 * M, 100 * M],
  ['br-sea', 'mpls', 100 * M, 100 * M],
  ['br-phx', 'mpls', 50 * M, 50 * M],
  ['br-nyc', 'inet', 1000 * M, 100 * M],
  ['br-bos', 'inet', 500 * M, 50 * M],
  ['br-phl', 'inet', 300 * M, 30 * M],
  ['br-atl', 'inet', 500 * M, 50 * M],
  ['br-chi', 'inet', 500 * M, 50 * M],
  ['br-dal', 'inet', 500 * M, 50 * M],
  ['br-sea', 'inet', 500 * M, 50 * M],
  ['br-sea', 'lte', 100 * M, 30 * M],
  ['br-phx', 'lte', 100 * M, 30 * M],
];

const rate = (bps) => (bps >= G ? `${bps / G}G` : `${bps / M}M`);

const nodes = N.map(([id, label, icon, x, y]) => {
  const n = clone(nodeT);
  Object.assign(n, { id: `node-${id}`, label, position: [x, y] });
  for (const k of Object.keys(n.anchors)) {
    n.anchors[k] = { numLinks: 0, numFilledLinks: 0 };
  }
  n.nodeIcon = { ...n.nodeIcon, src: `${ICON}${icon}.svg`, name: icon, size: { width: 40, height: 40 } };
  delete n.statusQuery;
  delete n.nodeStatusColorTarget;
  // Branches and hub edges: how many of their tunnels are up.
  if (id.startsWith('br-') || id.startsWith('dc-edge')) {
    // A count: no decimal places (#557).
    n.tooltipMetrics = [{ label: 'Tunnels up', query: `TUNNELS ${id}`, units: 'none', decimals: 0 }];
  } else {
    delete n.tooltipMetrics;
  }
  return n;
});
const byId = Object.fromEntries(nodes.map((n) => [n.id.slice(5), n]));

const baseLink = (a, z, name) => {
  const l = clone(linkT);
  l.id = `link-${name}`;
  l.stroke = 5;
  l.units = 'bps';
  l.statusDownColor = '#8F3BB8';
  delete l.tooltipMetrics;
  byId[a].anchors['0'].numLinks++;
  byId[z].anchors['0'].numLinks++;
  l.nodes = [a, z];
  return l;
};

const hubLinks = HUB.map(([a, z, cap, portA, portZ, waypoints]) => {
  const name = `${a}<->${z}`;
  const l = baseLink(a, z, name);
  l.sides.A = { ...l.sides.A, query: `${name} to-branch`, bandwidth: cap, anchor: 0, directionLabel: 'to branches' };
  l.sides.Z = { ...l.sides.Z, query: `${name} to-hub`, bandwidth: cap, anchor: 0, directionLabel: 'to the hub' };
  l.sides.A.portLabel = portA;
  if (portZ) {
    l.sides.Z.portLabel = portZ;
  } else {
    delete l.sides.Z.portLabel;
  }
  l.statusQuery = `LINK ${name}`;
  if (waypoints) {
    l.waypoints = waypoints;
    l.cornerRadius = 24;
  }
  return l;
});

const tunnelLinks = TUNNELS.map(([br, transport, down, up]) => {
  const name = `${br}/${transport}`;
  const label = byId[br].label;
  const l = baseLink(br, transport, name);
  // Side A is what the branch sends to the hub, side Z what the hub sends
  // back; each side's bandwidth is the circuit's rate that way.
  l.sides.A = { ...l.sides.A, query: `${name} to-hub`, bandwidth: up, anchor: 0, directionLabel: 'to the hub' };
  l.sides.Z = { ...l.sides.Z, query: `${name} to-branch`, bandwidth: down, anchor: 0, directionLabel: `to ${label}` };
  // The circuit's rate at the branch end (down/up when they differ).
  l.sides.A.portLabel = down === up ? rate(down) : `${rate(down)}/${rate(up)}`;
  l.sides.A.portLabelDistance = 6;
  delete l.sides.Z.portLabel;
  // Labels away from the transport, where eight links meet.
  l.sides.A.labelOffset = 45;
  l.sides.Z.labelOffset = 95;
  l.tooltipMetrics = [
    ['Latency', 'LAT', 'ms'],
    ['Jitter', 'JIT', 'ms'],
    ['Loss', 'LOSS', 'percent'],
    ['SLA class', 'SLA', 'none'],
  ].map(([mLabel, key, units]) => ({
    label: mLabel,
    queryA: `${key} ${name} to-hub`,
    queryZ: `${key} ${name} to-branch`,
    units,
    // The SLA class is a code: the tooltip shows its name (#557).
    ...(key === 'SLA'
      ? {
          valueMappings: [
            { value: 2, text: 'voice' },
            { value: 1, text: 'business' },
            { value: 0, text: 'default' },
          ],
        }
      : {}),
  }));
  l.statusQuery = `BFD ${name}`;
  return l;
});

const links = [...hubLinks, ...tunnelLinks];
// Embed the final node objects (anchor counts included) in each link.
for (const l of links) {
  l.nodes = l.nodes.map((id) => byId[id]);
}

const range = { instant: false, range: true };
const targets = [
  { expr: 'wm_sdwan_tunnel_bps', legendFormat: '{{tunnel}} {{direction}}' },
  { expr: 'wm_sdwan_tunnel_up', legendFormat: 'BFD {{tunnel}}' },
  { expr: 'wm_sdwan_tunnel_latency_ms', legendFormat: 'LAT {{tunnel}} {{direction}}' },
  { expr: 'wm_sdwan_tunnel_jitter_ms', legendFormat: 'JIT {{tunnel}} {{direction}}' },
  { expr: 'wm_sdwan_tunnel_loss_pct', legendFormat: 'LOSS {{tunnel}} {{direction}}' },
  { expr: 'wm_sdwan_tunnel_sla_class', legendFormat: 'SLA {{tunnel}} {{direction}}' },
  { expr: 'wm_sdwan_link_bps', legendFormat: '{{link}} {{direction}}' },
  { expr: 'wm_sdwan_link_up', legendFormat: 'LINK {{link}}' },
  { expr: 'wm_sdwan_tunnels_up', legendFormat: 'TUNNELS {{device}}' },
].map((t, i) => ({ ...panelT.targets[0], refId: String.fromCharCode(65 + i), ...range, ...t }));

const DESCRIPTION =
  'A hub data centre and eight branches over an MPLS L3VPN, broadband internet and LTE. Each branch link is its circuit and its IPsec tunnel to the hub: colored by utilization, labelled with the tunnel traffic, with one-way latency, jitter, loss and the SLA class met in the tooltip and BFD as the link status. One hour is one business day. Every hour: BR-CHI loses its broadband tunnel (minutes 14 to 19), a brownout on the carrier east PE degrades the MPLS tunnels of BR-NYC, BR-BOS, BR-PHL and BR-ATL and app-aware routing steers their voice and business traffic to broadband (minutes 24 to 36), and a fiber cut leaves BR-SEA on LTE alone (minutes 38 to 45).';

function dashboard(animated) {
  const panel = clone(panelT);
  panel.title = `SD-WAN overlay: tunnel traffic per circuit, BFD state, latency, jitter and loss${
    animated ? '' : ' (no animation)'
  }`;
  panel.gridPos = { h: 26, w: 24, x: 0, y: 0 };
  panel.targets = targets;
  const wm = panel.options.weathermap;
  wm.id = animated ? 'wm-sdwan-overlay' : 'wm-sdwan-overlay-static';
  wm.nodes = nodes;
  wm.links = animated ? links : links.map((l) => ({ ...l, statusBlink: false }));
  wm.settings.link = {
    ...wm.settings.link,
    valueMappingMode: 'last',
    defaultUnits: 'bps',
    linkDecimals: 1,
    labelCollision: true,
    // Scrub the window to replay the hour's faults.
    timeline: { enabled: true },
  };
  // The animation legend is off, for a clearer map.
  wm.settings.animation = { ...wm.settings.animation, enabled: animated, showLegend: false };
  wm.settings.panel = { ...wm.settings.panel, panelSize: { width: 1250, height: 850 } };
  delete wm.settings.panel.backgroundImage;
  wm.settings.scale = {
    ...wm.settings.scale,
    title: 'Circuit use',
    position: { x: 84, y: 3 },
    size: { width: 30, height: 130 },
  };
  const dash = {
    ...tmpl,
    uid: wm.id,
    title: `SD-WAN Demo — Hub and branches over MPLS, internet and LTE${animated ? '' : ' (static)'}`,
    description: animated ? DESCRIPTION : `${DESCRIPTION} This copy has traffic animation off.`,
    tags: ['weathermap', 'demo', 'sdwan', 'scenario', ...(animated ? ['animation'] : ['static'])],
    time: { from: 'now-1h', to: 'now' },
    panels: [panel],
    version: 1,
  };
  delete dash.id;
  return dash;
}

for (const animated of [true, false]) {
  const dash = dashboard(animated);
  fs.writeFileSync(path.join(DASH_DIR, `${dash.uid}.json`), JSON.stringify(dash, null, 2) + '\n');
  console.log(`wrote ${dash.uid}.json: ${nodes.length} nodes, ${links.length} links`);
}
