#!/usr/bin/env node
/*
 * Generates the data-centre leaf-spine demo (#557), twice:
 *   testing/grafana/dashboards/wm-leaf-spine.json         traffic animation on
 *   testing/grafana/dashboards/wm-leaf-spine-static.json  traffic animation off
 * so both render paths are exercised with the same map and data.
 *
 * Four spines and eight leaves (three MLAG pairs of server leaves and a pair
 * of border leaves), every leaf with one 400G uplink to every spine (ECMP).
 * The border leaves hairpin traffic through a firewall each over a 4 x 100G
 * LACP bundle, and reach the internet over two 100G transit links. Every link
 * is colored and labelled by its utilization, with its operational status,
 * errors, discards and, on the firewall bundles, the members in the tooltip.
 * The bundles' bandwidth comes from a query (live members x 100G), so a member
 * going down raises the bundle's utilization, and their status is the share
 * of members up, mapped to up, degraded or down (#557).
 *
 * Fed by simulateLeafSpine in testing/exporter/sim/leafspine.js (wm_ls_*). Panel
 * and link defaults come from the animated traffic demo, so run
 * generate-animated-dashboard.py first if that changes.
 *
 * Usage: node testing/scripts/generate-leaf-spine-demo.js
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
// The demo Prometheus by its provisioned uid, not its name: public dashboards
// look a data source up by uid only (#578).
const PROMETHEUS = { type: 'prometheus', uid: 'prometheus-wm' };
const clone = (o) => JSON.parse(JSON.stringify(o));

// Anchors (src/types.ts): where on a node a link attaches.
const TOP = 1;
const BOTTOM = 2;
const LEFT = 3;
const RIGHT = 4;

const SPINES = ['SPINE-1', 'SPINE-2', 'SPINE-3', 'SPINE-4'];
const LEAVES = ['LEAF-1', 'LEAF-2', 'LEAF-3', 'LEAF-4', 'LEAF-5', 'LEAF-6', 'BORDER-1', 'BORDER-2'];

// label (the exporter's device name), icon, x, y, node tooltip
const BGP_SPINE = [['BGP peers up', 'BGP', 'none']];
const BGP_LEAF = [['ECMP uplinks (BGP)', 'BGP', 'none']];
const N = [
  ['SPINE-1', 'cisco/nexus-7000', 360, 70, BGP_SPINE],
  ['SPINE-2', 'cisco/nexus-7000', 600, 70, BGP_SPINE],
  ['SPINE-3', 'cisco/nexus-7000', 840, 70, BGP_SPINE],
  ['SPINE-4', 'cisco/nexus-7000', 1080, 70, BGP_SPINE],
  ['LEAF-1', 'cisco/nexus-5000', 100, 540, BGP_LEAF],
  ['LEAF-2', 'cisco/nexus-5000', 260, 540, BGP_LEAF],
  ['LEAF-3', 'cisco/nexus-5000', 440, 540, BGP_LEAF],
  ['LEAF-4', 'cisco/nexus-5000', 600, 540, BGP_LEAF],
  ['LEAF-5', 'cisco/nexus-5000', 780, 540, BGP_LEAF],
  ['LEAF-6', 'cisco/nexus-5000', 940, 540, BGP_LEAF],
  ['BORDER-1', 'cisco/layer-3-switch', 1180, 540, BGP_LEAF],
  ['BORDER-2', 'cisco/layer-3-switch', 1340, 540, BGP_LEAF],
  ['FW-1', 'vendors/paloalto-firewall', 1100, 720, []],
  ['FW-2', 'vendors/paloalto-firewall', 1420, 720, []],
  ['INTERNET', 'networking/cloud', 1260, 780, null],
];

const id = (label) => label.toLowerCase();
const G = 1e9;

const nodes = N.map(([label, icon, x, y, tooltip]) => {
  const n = clone(nodeT);
  Object.assign(n, { id: `node-${id(label)}`, label, position: [x, y] });
  for (const k of Object.keys(n.anchors)) {
    n.anchors[k] = { numLinks: 0, numFilledLinks: 0 };
  }
  n.nodeIcon = { ...n.nodeIcon, src: `${ICON}${icon}.svg`, name: icon, size: { width: 40, height: 30 } };
  if (tooltip === null) {
    // The internet is not ours to watch.
    delete n.tooltipMetrics;
    delete n.statusQuery;
    delete n.nodeStatusColorTarget;
  } else {
    n.tooltipMetrics = tooltip.map(([metric, key, units]) => ({ label: metric, query: `${key} ${label}`, units }));
    n.statusQuery = `STATUS ${label}`;
    n.nodeStatusColorTarget = 'both';
  }
  return n;
});
const byId = Object.fromEntries(nodes.map((n) => [n.id.slice(5), n]));

// One link: A and Z (exporter device names), each side's anchor, label offset
// and port label, and the rest of the link's own settings.
function makeLink(a, z, opts) {
  const link = `${id(a)}<->${id(z)}`;
  const l = clone(linkT);
  l.id = `link-${link}`;
  const side = (s, dir, o) => {
    const out = {
      ...l.sides[s],
      query: `${link} ${dir}`,
      bandwidth: o.bandwidth ?? 0,
      anchor: o.anchor,
      labelOffset: o.labelOffset ?? 55,
      directionLabel: o.direction,
    };
    delete out.portLabel;
    if (o.port) {
      out.portLabel = o.port;
    }
    if (o.portLabelDistance) {
      out.portLabelDistance = o.portLabelDistance;
    }
    if (o.bandwidthQuery) {
      out.bandwidthQuery = o.bandwidthQuery;
    }
    return out;
  };
  // Side A is what A transmits (A to Z), side Z what Z sends back.
  l.sides.A = side('A', 'tx', opts.A);
  l.sides.Z = side('Z', 'rx', opts.Z);
  l.units = 'bps';
  l.stroke = opts.stroke ?? 4;
  l.tooltipMetrics = opts.tooltip ?? [];
  l.statusQuery = opts.status ?? `LINK ${link}`;
  if (opts.statusMappings) {
    l.statusMappings = opts.statusMappings;
  }
  l.statusDownColor = '#8F3BB8';
  if (opts.offset) {
    l.linkOffset = opts.offset;
  }
  byId[id(a)].anchors[String(opts.A.anchor)].numLinks++;
  byId[id(z)].anchors[String(opts.Z.anchor)].numLinks++;
  return l;
}

const errors = (link) => ({ label: 'CRC errors', queryA: `ERR ${link}`, units: 'pps' });
const links = [];

// The fabric: every leaf to every spine, 400G, one ECMP path each. The value
// labels stand in a row per spine, staggered so 64 of them stay readable: the
// upstream (A) labels near the leaves, the downstream (Z) labels near the spines.
for (const leaf of LEAVES) {
  SPINES.forEach((spine, si) => {
    const link = `${id(leaf)}<->${id(spine)}`;
    const leafPort = `Ethernet1/${49 + si}`;
    const spinePort = `Ethernet1/${LEAVES.indexOf(leaf) + 1}`;
    links.push(
      makeLink(leaf, spine, {
        A: {
          anchor: TOP,
          bandwidth: 400 * G,
          labelOffset: 40 + 14 * si,
          direction: `Upstream (${leaf} ${leafPort})`,
        },
        Z: {
          anchor: BOTTOM,
          bandwidth: 400 * G,
          labelOffset: 40 + 14 * si,
          direction: `Downstream (${spine} ${spinePort})`,
        },
        stroke: 3,
        tooltip: [errors(link)],
      })
    );
  });
}

// MLAG peer links: 2 x 100G, side by side.
for (const [a, z] of [
  ['LEAF-1', 'LEAF-2'],
  ['LEAF-3', 'LEAF-4'],
  ['LEAF-5', 'LEAF-6'],
  ['BORDER-1', 'BORDER-2'],
]) {
  const link = `${id(a)}<->${id(z)}`;
  links.push(
    makeLink(a, z, {
      A: { anchor: RIGHT, bandwidth: 200 * G, labelOffset: 60, direction: `${a} to ${z}`, port: 'Po1' },
      Z: { anchor: LEFT, bandwidth: 200 * G, labelOffset: 60, direction: `${z} to ${a}` },
      tooltip: [errors(link)],
    })
  );
}

// The firewall bundles: 4 x 100G LACP, bandwidth from the live members. The
// firewalls hang off the border leaves ("on a stick"): inside and outside
// VLANs share the bundle.
function firewallBundle(a, z) {
  const link = `${id(a)}<->${id(z)}`;
  const members = ['Ethernet1/41', 'Ethernet1/42', 'Ethernet1/43', 'Ethernet1/44'];
  links.push(
    makeLink(a, z, {
      A: {
        anchor: BOTTOM,
        bandwidthQuery: `CAP ${link}`,
        bandwidth: 400 * G,
        direction: `To ${z}`,
        port: 'Po10',
      },
      Z: { anchor: TOP, bandwidthQuery: `CAP ${link}`, bandwidth: 400 * G, direction: `From ${z}`, port: 'ae1' },
      stroke: 6,
      // The bundle's status is the share of its members up (#557): all four
      // up, three or two degraded (up, short of capacity), one or none down.
      status: `BUNDLE ${link}`,
      statusMappings: [
        { value: 0, state: 'down' },
        { value: 0.5, state: 'degraded' },
        { value: 1, state: 'up' },
      ],
      tooltip: [
        // The bundle's, not a side's: one row with no side (#557).
        { label: 'LACP members up (of 4)', queryA: `MEMBERS ${link}`, units: 'none', scope: 'link' },
        { label: 'Bundle capacity', queryA: `CAP ${link}`, units: 'bps', scope: 'link' },
        ...members.map((m) => ({
          label: `Member ${m}`,
          queryA: `MEMBER ${link} ${m} tx`,
          queryZ: `MEMBER ${link} ${m} rx`,
          units: 'bps',
        })),
        errors(link),
      ],
    })
  );
}

// Transit: 100G to two ISPs.
function transit(a, isp, zSide = {}) {
  const link = `${id(a)}<->internet`;
  links.push(
    makeLink(a, 'INTERNET', {
      A: { anchor: BOTTOM, bandwidth: 100 * G, direction: `Egress to ${isp}`, port: 'Ethernet1/45' },
      Z: { anchor: TOP, bandwidth: 100 * G, direction: `Ingress from ${isp}`, port: isp, ...zSide },
      stroke: 5,
      tooltip: [
        { label: 'Output discards', queryA: `DISC ${link} tx`, queryZ: `DISC ${link} rx`, units: 'pps' },
        errors(link),
      ],
    })
  );
}

// A border leaf's two links leave its bottom edge side by side, in the order
// they are listed: the one heading left first, so they don't cross under it
// and over each other's port label (#722). BORDER-1's firewall is to its
// left, BORDER-2's to its right.
firewallBundle('BORDER-1', 'FW-1');
transit('BORDER-1', 'ISP-A');
// ISP-B's port label sits on the inside of its link at INTERNET, where the
// link runs into the cloud: moved out, clear of the line.
transit('BORDER-2', 'ISP-B', { portLabelDistance: 8 });
firewallBundle('BORDER-2', 'FW-2');

// Embed the final node objects (anchor counts included) in each link.
for (const l of links) {
  const [a, z] = l.id.slice(5).split('<->');
  l.nodes = [byId[a], byId[z]];
}

const range = { instant: false, range: true };
const targets = [
  { expr: 'wm_ls_link_bps', legendFormat: '{{link}} {{direction}}' },
  { expr: 'wm_ls_link_status', legendFormat: 'LINK {{link}}' },
  { expr: 'wm_ls_device_status', legendFormat: 'STATUS {{device}}' },
  { expr: 'wm_ls_lag_capacity_bps', legendFormat: 'CAP {{link}}' },
  { expr: 'wm_ls_lag_members_up', legendFormat: 'MEMBERS {{link}}' },
  { expr: 'wm_ls_lag_member_bps', legendFormat: 'MEMBER {{link}} {{member}} {{direction}}' },
  { expr: 'wm_ls_link_errors', legendFormat: 'ERR {{link}}' },
  { expr: 'wm_ls_link_discards', legendFormat: 'DISC {{link}} {{direction}}' },
  { expr: 'wm_ls_bgp_peers_up', legendFormat: 'BGP {{device}}' },
  // A bundle's share of members up, its status (#557).
  { expr: 'wm_ls_lag_status', legendFormat: 'BUNDLE {{link}}' },
].map((t, i) => ({
  ...panelT.targets[0],
  refId: String.fromCharCode(65 + i),
  ...range,
  ...t,
}));

function dashboard(animated) {
  const panel = clone(panelT);
  panel.title = `Leaf-spine fabric: utilization per link, ECMP over four spines${animated ? '' : ' (static)'}`;
  panel.gridPos = { h: 26, w: 24, x: 0, y: 0 };
  panel.datasource = PROMETHEUS;
  panel.targets = clone(targets);

  const wm = panel.options.weathermap;
  wm.id = animated ? 'wm-leaf-spine' : 'wm-leaf-spine-static';
  wm.nodes = clone(nodes);
  wm.links = clone(links);
  for (const l of wm.links) {
    // Blinking is animation: only the animated map does it.
    l.statusBlink = animated;
  }
  wm.settings.link = {
    ...wm.settings.link,
    showAllWithPercentage: true,
    linkDecimals: 0,
    valueMappingMode: 'last',
    // Scrub the window to replay the spine reload, the flapping uplink and the
    // bundle running on three members.
    timeline: { enabled: true },
  };
  wm.settings.fontSizing = { ...wm.settings.fontSizing, node: 11, link: 9 };
  // The animation legend stays off: it sits in the bottom-left corner, over
  // the timeline slider's label, when both are on.
  wm.settings.animation = { ...wm.settings.animation, enabled: animated, showLegend: false };
  wm.settings.panel = { ...wm.settings.panel, panelSize: { width: 1520, height: 840 } };
  delete wm.settings.panel.backgroundImage;
  wm.settings.scale = {
    ...wm.settings.scale,
    title: 'Utilization',
    // Top left: above the spines on a narrow panel (the map is drawn to the
    // panel's width there, with room above it) and left of SPINE-1 on a wide
    // one. Lower down it ran into the SPINE-1 to LEAF-1 arrowheads (#722).
    position: { x: 1, y: 1 },
    size: { width: 40, height: 150 },
  };

  const dash = {
    ...tmpl,
    uid: wm.id,
    title: `Leaf-spine Demo — DC fabric, ECMP and LACP${animated ? '' : ' (static)'}`,
    description:
      "A data-centre leaf-spine fabric: four spines, three MLAG pairs of server leaves and a pair of border leaves, every leaf with a 400G uplink to every spine (ECMP), firewalls on 4 x 100G LACP bundles and two 100G transit links. Links show utilization; the bundles take their bandwidth from the live members. Every hour: minutes 5-13 a bundle member is down (BORDER-2 to FW-2 runs on 300G and is drawn degraded, with an amber outline), 17-23 SPINE-3 reloads and ECMP moves its traffic to the other three spines, 28-36 LEAF-4 to SPINE-2 flaps, and 42-54 a backup job congests BORDER-1's transit link." +
      (animated ? '' : ' The same map with traffic animation off.'),
    tags: ['weathermap', 'demo', 'scenario', 'leaf-spine', 'ecmp', 'lacp', animated ? 'animation' : 'static'],
    time: { from: 'now-30m', to: 'now' },
    panels: [panel],
    version: 1,
  };
  delete dash.id;
  return dash;
}

for (const animated of [true, false]) {
  const dash = dashboard(animated);
  const file = `${dash.uid}.json`;
  fs.writeFileSync(path.join(DASH_DIR, file), JSON.stringify(dash, null, 2) + '\n');
  console.log(`wrote ${file}: ${nodes.length} nodes, ${links.length} links`);
}
