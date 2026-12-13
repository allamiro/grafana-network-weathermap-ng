#!/usr/bin/env node
/*
 * Generates the internet exchange (IX) demo (#557), twice: with traffic
 * animation (testing/grafana/dashboards/wm-ix-peering.json) and without
 * (wm-ix-peering-static.json), so both render paths are exercised.
 *
 * Northwind (AS64500), a regional ISP, maps its peering edge: its core and
 * two border routers; the IX's two switches and route servers RS1 and RS2;
 * the other ten members' ports at their port speeds, as the IX publishes
 * them; Northwind's private interconnects (two parallel 100G links to
 * STREAMCO, one to CLOUDNINE) and its two transit providers. Traffic links
 * are colored by utilization; Northwind's four route-server BGP sessions are
 * links too, labelled with the prefixes each way and colored by how full the
 * max-prefix limit is, with the session state as the link status.
 *
 * Fed by simulateIX in testing/exporter/sim/ix.js. Panel and link defaults come
 * from the animated traffic demo, so run generate-animated-dashboard.py first
 * if that changes.
 *
 * Usage: node testing/scripts/generate-ix-demo.js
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
const G = 1e9;

// id (the exporter's name), label, icon, x, y
const N = [
  ['transit-a', 'TRANSIT-A AS64511', 'networking/cloud', 105, 110],
  ['nw-core', 'NW-CORE', 'cisco/layer-3-switch', 105, 420],
  ['transit-b', 'TRANSIT-B AS64512', 'networking/cloud', 105, 720],
  ['nw-br1', 'NW-BR1', 'cisco/router', 330, 250],
  ['nw-br2', 'NW-BR2', 'cisco/router', 330, 600],
  ['rs1', 'RS1', 'networking/server', 590, 370],
  ['rs2', 'RS2', 'networking/server', 590, 490],
  ['ix-sw-1', 'IX-SW-1', 'cisco/nexus-7000', 830, 250],
  ['ix-sw-2', 'IX-SW-2', 'cisco/nexus-7000', 830, 600],
  // The other members, on IX-SW-1 and then IX-SW-2.
  ['streamco', 'STREAMCO AS64501', 'networking/web-service', 1150, 50],
  ['cdn-edge', 'CDN-EDGE AS64502', 'cisco/web-cluster', 1150, 130],
  ['socialnet', 'SOCIALNET AS64504', 'networking/web-service', 1150, 210],
  ['hosting-one', 'HOSTING-ONE AS64510', 'networking/server', 1150, 290],
  ['uni-net', 'UNI-NET AS64508', 'cisco/university', 1150, 370],
  ['metro-isp', 'METRO-ISP AS64506', 'cisco/router', 1150, 450],
  ['mobile-one', 'MOBILE-ONE AS64507', 'cisco/radio-tower', 1150, 530],
  ['gamehost', 'GAMEHOST AS64505', 'networking/server', 1150, 610],
  ['anycast-dns', 'ANYCAST-DNS AS64509', 'cisco/directory-server', 1150, 690],
  ['cloudnine', 'CLOUDNINE AS64503', 'networking/cloud', 1150, 770],
];

// Member ports: switch, member, port speed and its label. Matches ixMembers
// in sim/ix.js.
const PORTS = [
  ['ix-sw-1', 'streamco', 400 * G, '4×100G'],
  ['ix-sw-1', 'cdn-edge', 200 * G, '2×100G'],
  ['ix-sw-1', 'socialnet', 100 * G, '100G'],
  ['ix-sw-1', 'hosting-one', 40 * G, '4×10G'],
  ['ix-sw-1', 'uni-net', 10 * G, '10G'],
  ['ix-sw-2', 'metro-isp', 100 * G, '100G'],
  ['ix-sw-2', 'mobile-one', 100 * G, '100G'],
  ['ix-sw-2', 'gamehost', 20 * G, '2×10G'],
  ['ix-sw-2', 'anycast-dns', 10 * G, '10G'],
  ['ix-sw-2', 'cloudnine', 100 * G, '100G'],
];
// Far enough below the map's top edge that the upper PNI's value labels
// stay inside the map when they grow (Minimum Label Size, #722).
const OVER_THE_TOP = [
  { x: 390, y: 30 },
  { x: 1060, y: 30 },
];
const ALONG_THE_BOTTOM = [
  { x: 480, y: 790 },
  { x: 1060, y: 790 },
];
// Northwind's links and the fabric's: A, Z, suffix, capacity, A-side port
// label, link offset, waypoints.
const EDGE = [
  ['nw-core', 'nw-br1', '', 400 * G, ''],
  ['nw-core', 'nw-br2', '', 400 * G, ''],
  ['nw-br1', 'transit-a', '', 100 * G, 'et-0/0/2'],
  ['nw-br2', 'transit-b', '', 100 * G, 'et-0/0/2'],
  ['nw-br1', 'ix-sw-1', '', 100 * G, 'et-0/0/0'],
  ['nw-br2', 'ix-sw-2', '', 100 * G, 'et-0/0/0'],
  ['ix-sw-1', 'ix-sw-2', '', 400 * G, '4×100G'],
  ['ix-sw-1', 'rs1', '', 10 * G, ''],
  ['ix-sw-2', 'rs2', '', 10 * G, ''],
  // PNIs, routed around the fabric: two parallel 100G links to STREAMCO
  // over the top, one to CLOUDNINE along the bottom.
  ['nw-br1', 'streamco', '/1', 100 * G, 'PNI-1', -13, OVER_THE_TOP],
  ['nw-br1', 'streamco', '/2', 100 * G, 'PNI-2', 13, OVER_THE_TOP],
  ['nw-br2', 'cloudnine', '', 100 * G, 'PNI-3', 0, ALONG_THE_BOTTOM],
];
// Northwind's route-server sessions.
const SESSIONS = [
  ['nw-br1', 'rs1'],
  ['nw-br1', 'rs2'],
  ['nw-br2', 'rs1'],
  ['nw-br2', 'rs2'],
];
// The limits: the route servers accept up to 5,000 prefixes from Northwind,
// and Northwind up to 200,000 from each route server.
const RS_LIMIT_FOR_US = 5000;
// The BGP finite state machine's states, as bgpPeerState numbers them: the
// tooltip shows the name, not the number (#557).
const BGP_STATES = ['Idle', 'Connect', 'Active', 'OpenSent', 'OpenConfirm', 'Established'].map((text, i) => ({
  value: i + 1,
  text,
}));
const OUR_MAX_PREFIX = 200000;

const nodes = N.map(([id, label, icon, x, y]) => {
  const n = clone(nodeT);
  Object.assign(n, { id: `node-${id}`, label, position: [x, y] });
  for (const k of Object.keys(n.anchors)) {
    n.anchors[k] = { numLinks: 0, numFilledLinks: 0 };
  }
  n.nodeIcon = { ...n.nodeIcon, src: `${ICON}${icon}.svg`, name: icon, size: { width: 36, height: 36 } };
  delete n.tooltipMetrics;
  delete n.statusQuery;
  delete n.nodeStatusColorTarget;
  return n;
});
const byId = Object.fromEntries(nodes.map((n) => [n.id.slice(5), n]));
const short = (id) => byId[id].label.split(' ')[0];

const baseLink = (a, z, name, cap) => {
  const l = clone(linkT);
  l.id = `link-${name}`;
  l.stroke = 5;
  l.units = 'bps';
  l.statusQuery = `LINK ${name}`;
  l.statusDownColor = '#8F3BB8';
  delete l.tooltipMetrics;
  l.sides.A = { ...l.sides.A, query: `${name} a-z`, bandwidth: cap, anchor: 0, directionLabel: `to ${short(z)}` };
  l.sides.Z = { ...l.sides.Z, query: `${name} z-a`, bandwidth: cap, anchor: 0, directionLabel: `to ${short(a)}` };
  delete l.sides.A.portLabel;
  delete l.sides.Z.portLabel;
  byId[a].anchors['0'].numLinks++;
  byId[z].anchors['0'].numLinks++;
  l.nodes = [a, z];
  return l;
};
const discards = (name) => ({
  label: 'Discards',
  queryA: `DISC ${name} a-z`,
  queryZ: `DISC ${name} z-a`,
  units: 'pps',
});

const portLinks = PORTS.map(([sw, member, cap, speed]) => {
  const name = `${sw}<->${member}`;
  const l = baseLink(sw, member, name, cap);
  l.sides.Z.portLabel = speed;
  l.sides.Z.portLabelDistance = 4;
  // Labels away from the switch, where five ports meet.
  l.sides.A.labelOffset = 95;
  l.sides.Z.labelOffset = 45;
  l.tooltipMetrics = [discards(name)];
  return l;
});
const edgeLinks = EDGE.map(([a, z, suffix, cap, portA, offset, waypoints]) => {
  const name = `${a}<->${z}${suffix}`;
  const l = baseLink(a, z, name, cap);
  if (portA) {
    l.sides.A.portLabel = portA;
  }
  if (offset) {
    l.linkOffset = offset;
  }
  if (waypoints) {
    l.waypoints = waypoints;
    l.cornerRadius = 28;
  }
  if (a.startsWith('nw-br') && z.startsWith('ix-sw')) {
    l.tooltipMetrics = [discards(name)];
  }
  return l;
});
const sessionLinks = SESSIONS.map(([br, rs]) => {
  const name = `${br}<->${rs}`;
  const l = clone(linkT);
  l.id = `link-bgp-${name}`;
  l.stroke = 3;
  l.units = 'short';
  // The sides' Bandwidth holds the max-prefix limits: the tooltip says so
  // (#557).
  l.capacityLabel = 'Max-prefix limit';
  // Prefixes, not traffic: no dots.
  l.animation = 'disabled';
  l.sides.A = {
    ...l.sides.A,
    query: `PFX ${name} advertised`,
    bandwidth: RS_LIMIT_FOR_US,
    anchor: 0,
    directionLabel: 'advertised',
  };
  l.sides.Z = {
    ...l.sides.Z,
    query: `PFX ${name} received`,
    bandwidth: OUR_MAX_PREFIX,
    anchor: 0,
    directionLabel: 'received',
  };
  delete l.sides.A.portLabel;
  delete l.sides.Z.portLabel;
  // The session's state, not a side's: one row with no side (#557).
  l.tooltipMetrics = [
    { label: 'BGP state', queryA: `STATE ${name}`, units: 'none', valueMappings: BGP_STATES, scope: 'link' },
  ];
  l.statusQuery = `BGP ${name}`;
  l.statusDownColor = '#8F3BB8';
  byId[br].anchors['0'].numLinks++;
  byId[rs].anchors['0'].numLinks++;
  l.nodes = [br, rs];
  return l;
});

const links = [...edgeLinks, ...portLinks, ...sessionLinks];
for (const l of links) {
  l.nodes = l.nodes.map((id) => byId[id]);
}

const range = { instant: false, range: true };
const targets = [
  { expr: 'wm_ix_link_bps', legendFormat: '{{link}} {{direction}}' },
  { expr: 'wm_ix_link_up', legendFormat: 'LINK {{link}}' },
  { expr: 'wm_ix_link_discards_pps', legendFormat: 'DISC {{link}} {{direction}}' },
  { expr: 'wm_ix_bgp_prefixes', legendFormat: 'PFX {{session}} {{direction}}' },
  { expr: 'wm_ix_bgp_up', legendFormat: 'BGP {{session}}' },
  { expr: 'wm_ix_bgp_state', legendFormat: 'STATE {{session}}' },
].map((t, i) => ({ ...panelT.targets[0], refId: String.fromCharCode(65 + i), ...range, ...t }));

const DESCRIPTION =
  'Northwind (AS64500), a regional ISP, at an internet exchange: its core and two border routers, the IX switches and route servers, ten other members at their port speeds, two PNIs and two transit providers. Traffic links are colored by utilization; the four route-server BGP sessions are links labelled with prefixes and colored by max-prefix fullness, with the session state as the link status. One hour is one day. Every hour: GAMEHOST loses its port (minutes 12 to 17); a member leaks a full table through the route servers, Northwind max-prefix tears down all four sessions and its route-server traffic moves to transit (minutes 28 to 34); and at the evening peak METRO-ISP port runs full (minutes 49 to 57).';

function dashboard(animated) {
  const panel = clone(panelT);
  panel.title = `IX peering edge: member ports, route-server sessions, PNIs and transit${
    animated ? '' : ' (no animation)'
  }`;
  panel.gridPos = { h: 26, w: 24, x: 0, y: 0 };
  panel.targets = targets;
  const wm = panel.options.weathermap;
  wm.id = animated ? 'wm-ix-peering' : 'wm-ix-peering-static';
  wm.nodes = nodes;
  wm.links = animated ? links : links.map((l) => ({ ...l, statusBlink: false }));
  wm.settings.link = {
    ...wm.settings.link,
    valueMappingMode: 'last',
    defaultUnits: 'bps',
    linkDecimals: 1,
    labelCollision: true,
    // The two PNIs' port labels each on the outer side of the pair (#557).
    portLabelsOutside: true,
    // Scrub the window to replay the hour's faults.
    timeline: { enabled: true },
  };
  // The animation legend is off, for a clearer map.
  wm.settings.animation = { ...wm.settings.animation, enabled: animated, showLegend: false };
  wm.settings.panel = { ...wm.settings.panel, panelSize: { width: 1260, height: 850 } };
  delete wm.settings.panel.backgroundImage;
  wm.settings.scale = {
    ...wm.settings.scale,
    title: 'Utilization',
    // Bottom left, right of TRANSIT-B and above the timeline: below the map
    // on a narrow panel (drawn to the panel's width, with room under it) and
    // in the empty corner left of the PNI-3 run on a wide one. At the top it
    // sat on the two PNIs to STREAMCO on a narrow panel (#722). Short, and
    // far enough right to clear the TRANSIT-B to NW-BR2 link rising beside
    // it on a wide panel.
    position: { x: 21, y: 80 },
    size: { width: 30, height: 110 },
  };
  const dash = {
    ...tmpl,
    uid: wm.id,
    title: `IX Demo — Peering edge with route servers, PNIs and transit${animated ? '' : ' (static)'}`,
    description: animated ? DESCRIPTION : `${DESCRIPTION} This copy has traffic animation off.`,
    tags: ['weathermap', 'demo', 'ix', 'bgp', 'scenario', ...(animated ? ['animation'] : ['static'])],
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
