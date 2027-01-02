#!/usr/bin/env node
/*
 * Generates the hybrid cloud demo (#557), twice:
 *   testing/grafana/dashboards/wm-cloud-hybrid.json         traffic animation on
 *   testing/grafana/dashboards/wm-cloud-hybrid-static.json  traffic animation off
 * so both render paths are exercised with the same map and data.
 *
 * An on-prem data centre (core switch, firewall, and a router in a
 * colocation facility) reaches an AWS transit gateway (TGW) over a 10G Direct
 * Connect and a two-tunnel site-to-site VPN across the internet. The TGW
 * attaches four VPCs and an egress VPC, whose NAT gateway and internet gateway
 * carry the VPCs' traffic out to SaaS. Every link is colored by utilization
 * and labelled with its throughput, with its state as the link status, the
 * tunnels' and Direct Connect's latency, loss, jitter and BGP prefixes in the
 * tooltip, and the internet node colored by the loss on the path to AWS. The
 * tunnels and Direct Connect are degraded while their loss is out of SLA (#557).
 *
 * Fed by simulateCloud in testing/exporter/sim/cloud.js (wm_cloud_*). Panel and
 * link defaults come from the animated traffic demo, so run
 * generate-animated-dashboard.py first if that changes.
 *
 * Usage: node testing/scripts/generate-cloud-hybrid-demo.js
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
const CENTER = 0;

// label (the exporter's device name), icon, x, y, node tooltip
const N = [
  ['CORE', 'cisco/layer-3-switch', 120, 400],
  ['FW', 'vendors/fortinet-firewall', 360, 220],
  ['DX-RTR', 'cisco/router', 360, 600],
  [
    'INTERNET',
    'networking/cloud',
    680,
    120,
    [
      ['Loss to the AWS VPN endpoints', 'LOSS internet', 'percent'],
      ['Latency', 'LAT internet', 'ms'],
      ['Jitter', 'JITTER internet', 'ms'],
    ],
  ],
  ['TGW', 'cloud/aws-router', 960, 400, [['No-route drops', 'NOROUTE TGW', 'pps']]],
  ['VPC-PROD', 'cloud/aws-cloud', 1340, 110],
  ['VPC-STAGE', 'cloud/aws-cloud', 1340, 270],
  ['VPC-SHARED', 'cloud/aws-cloud', 1340, 430],
  ['VPC-DATA', 'cloud/aws-cloud', 1340, 590],
  [
    'NAT-GW',
    'cloud/aws-firewall',
    960,
    630,
    [
      ['Active connections', 'CONN NAT-GW', 'short'],
      ['Port allocation errors', 'PORTERR NAT-GW', 'short'],
    ],
  ],
  ['IGW', 'cloud/aws-switch', 1150, 690],
  ['SAAS', 'networking/web-service', 1340, 730],
];

const id = (label) => label.toLowerCase();
const G = 1e9;

const nodes = N.map(([label, icon, x, y, tooltip]) => {
  const n = clone(nodeT);
  Object.assign(n, { id: `node-${id(label)}`, label, position: [x, y] });
  for (const k of Object.keys(n.anchors)) {
    n.anchors[k] = { numLinks: 0, numFilledLinks: 0 };
  }
  n.nodeIcon = { ...n.nodeIcon, src: `${ICON}${icon}.svg`, name: icon, size: { width: 40, height: 32 } };
  delete n.statusQuery;
  delete n.nodeStatusColorTarget;
  if (tooltip) {
    n.tooltipMetrics = tooltip.map(([metric, query, units]) => ({ label: metric, query, units }));
  } else {
    delete n.tooltipMetrics;
  }
  return n;
});
const byId = Object.fromEntries(nodes.map((n) => [n.id.slice(5), n]));

// The internet node is colored by the loss on the path to AWS: under 1 %
// green, 1 to 2.5 % orange (VoIP and interactive traffic suffer), 2.5 % and
// above red (TCP throughput collapses). Its Threshold Mappings and the rows
// of the status legend that names the colors (#722) are both made from this
// list; a row's label is also what the node's tooltip reads as its Status.
const INTERNET_LOSS = [
  { value: 0, color: '#73BF69', label: 'internet loss < 1%', id: 'leg-loss-low' },
  { value: 1, color: '#FF9830', label: 'internet loss 1\u20132.5%', id: 'leg-loss-some' },
  { value: 2.5, color: '#F2495C', label: 'internet loss \u2265 2.5%', id: 'leg-loss-heavy' },
];
Object.assign(byId.internet, {
  statusQuery: 'LOSS internet',
  statusValueMappings: INTERNET_LOSS.map(({ value, color }) => ({ value, color })),
  nodeStatusColorTarget: 'border',
});

// One link: A and Z (exporter device names, with an optional /suffix for
// parallel links), each side's bandwidth, port and direction labels, and the
// rest of the link's own settings.
function makeLink(a, z, opts) {
  const link = `${id(a)}<->${id(z)}${opts.suffix ?? ''}`;
  const l = clone(linkT);
  l.id = `link-${link}`;
  const side = (s, dir, o) => {
    const out = {
      ...l.sides[s],
      query: `${link} ${dir}`,
      bandwidth: opts.bandwidth,
      anchor: CENTER,
      labelOffset: o.labelOffset ?? 55,
      directionLabel: o.direction,
    };
    delete out.portLabel;
    if (o.port) {
      out.portLabel = o.port;
    }
    if (o.portOffset) {
      out.portLabelOffset = o.portOffset;
    }
    if (o.portDistance) {
      out.portLabelDistance = o.portDistance;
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
  if (opts.role) {
    l.role = opts.role;
  }
  if (opts.activeAbove !== undefined) {
    l.backupActiveAbove = opts.activeAbove;
  }
  l.statusDownColor = '#8F3BB8';
  if (opts.name) {
    l.name = opts.name;
  }
  if (opts.bandwidthDecimals !== undefined) {
    l.bandwidthDecimals = opts.bandwidthDecimals;
  }
  if (opts.offset) {
    l.linkOffset = opts.offset;
  }
  if (opts.waypoints) {
    l.waypoints = opts.waypoints;
    l.cornerRadius = 30;
  }
  byId[id(a)].anchors[String(CENTER)].numLinks++;
  byId[id(z)].anchors[String(CENTER)].numLinks++;
  return l;
}

// A path's status (#557): 1 while it is up and within SLA, 0.5 while it is up
// but its loss is 1 % or more, 0 while it is down. Mapped to up, degraded and
// down, so the tunnels show the brownout as well as the outage.
const SLA_STATUS = [
  { value: 0, state: 'down' },
  { value: 0.5, state: 'degraded' },
  { value: 1, state: 'up' },
];
const pathStatus = (link) => ({ status: `PATH ${link}`, statusMappings: SLA_STATUS });

// What every path to AWS reports: probe latency, loss and jitter, and the
// prefixes BGP learns over it. They belong to the path, not to a direction:
// one row each, with no side (#557).
const pathMetrics = (link) => [
  { label: 'Latency', queryA: `LAT ${link}`, units: 'ms', scope: 'link' },
  { label: 'Packet loss', queryA: `LOSS ${link}`, units: 'percent', scope: 'link' },
  { label: 'Jitter', queryA: `JITTER ${link}`, units: 'ms', scope: 'link' },
  // A count: no decimal places (#557).
  { label: 'BGP prefixes from AWS', queryA: `PFX ${link}`, units: 'none', decimals: 0, scope: 'link' },
];

const links = [
  makeLink('CORE', 'FW', {
    bandwidth: 10 * G,
    A: { direction: 'To the firewall', port: 'Et1/1' },
    Z: { direction: 'To the core', port: 'port1' },
  }),
  makeLink('CORE', 'DX-RTR', {
    bandwidth: 10 * G,
    A: { direction: 'To the colocation router', port: 'Et1/2' },
    Z: { direction: 'To the core', port: 'Te0/0/0' },
  }),
  // The VPN: two IPsec tunnels over the internet, drawn through it, side by
  // side. Tunnel 1 is primary; tunnel 2 is the backup BGP fails over to.
  //
  // Roles (#557): tunnel 2 is drawn muted while it carries only BGP
  // keepalives (about 40 kb/s each way) and highlighted once it carries more
  // than 1 Mb/s, as it does while tunnel 1 is down.
  ...[
    ['/tun1', 'tun1', 'VPN tunnel 1 (primary)', -10, 2, 'primary'],
    ['/tun2', 'tun2', 'VPN tunnel 2 (backup)', 10, 2, 'backup'],
  ].map(([suffix, port, name, offset, distance, role]) =>
    makeLink('FW', 'TGW', {
      suffix,
      bandwidth: 1.25 * G,
      // 1.25 Gb/s, not the panel's 1.3 (#557).
      bandwidthDecimals: 2,
      // Both tunnels join the same two nodes: the name tells them apart in
      // the tooltip's header and for screen readers (#557).
      name,
      A: { direction: 'to AWS', port, portOffset: 8, portDistance: distance },
      Z: { direction: 'from AWS' },
      offset,
      waypoints: [
        { x: 560, y: 152 },
        { x: 800, y: 152 },
      ],
      tooltip: pathMetrics(`fw<->tgw${suffix}`),
      ...pathStatus(`fw<->tgw${suffix}`),
      role,
      ...(role === 'backup' ? { activeAbove: 1e6 } : {}),
    })
  ),
  makeLink('DX-RTR', 'TGW', {
    bandwidth: 10 * G,
    stroke: 6,
    A: { direction: 'On-prem to AWS', port: 'Direct Connect 10G' },
    Z: { direction: 'AWS to on-prem' },
    tooltip: pathMetrics('dx-rtr<->tgw'),
    ...pathStatus('dx-rtr<->tgw'),
  }),
  // TGW attachments, 100G each way (the maximum per Availability Zone): the
  // VPC's CIDR at its end.
  ...[
    ['VPC-PROD', '10.10.0.0/16'],
    ['VPC-STAGE', '10.20.0.0/16'],
    ['VPC-SHARED', '10.30.0.0/16'],
    ['VPC-DATA', '10.40.0.0/16'],
  ].map(([vpc, cidr]) =>
    makeLink('TGW', vpc, {
      bandwidth: 100 * G,
      A: { direction: `Into ${vpc}` },
      Z: { direction: `Out of ${vpc}`, port: cidr },
    })
  ),
  // The egress VPC: the NAT gateway, the internet gateway, and out to SaaS.
  makeLink('TGW', 'NAT-GW', {
    bandwidth: 100 * G,
    A: { direction: 'Out to the internet' },
    Z: { direction: 'Return traffic', port: 'egress VPC' },
  }),
  makeLink('NAT-GW', 'IGW', {
    bandwidth: 100 * G,
    A: { direction: 'Out to the internet' },
    Z: { direction: 'Return traffic' },
  }),
  makeLink('IGW', 'SAAS', {
    bandwidth: 100 * G,
    A: { direction: 'To SaaS (M365, Salesforce, GitHub)' },
    Z: { direction: 'From SaaS' },
  }),
];

// Embed the final node objects (anchor counts included) in each link.
for (const l of links) {
  const [a, z] = l.id.slice(5).replace(/\/.*$/, '').split('<->');
  l.nodes = [byId[a], byId[z]];
}

const range = { instant: false, range: true };
const targets = [
  { expr: 'wm_cloud_link_bps', legendFormat: '{{link}} {{direction}}' },
  { expr: 'wm_cloud_link_status', legendFormat: 'LINK {{link}}' },
  { expr: 'wm_cloud_path_latency_ms', legendFormat: 'LAT {{link}}' },
  { expr: 'wm_cloud_path_loss_pct', legendFormat: 'LOSS {{link}}' },
  { expr: 'wm_cloud_path_jitter_ms', legendFormat: 'JITTER {{link}}' },
  { expr: 'wm_cloud_bgp_prefixes', legendFormat: 'PFX {{link}}' },
  { expr: 'wm_cloud_tgw_noroute_drops_pps', legendFormat: 'NOROUTE {{device}}' },
  { expr: 'wm_cloud_nat_active_connections', legendFormat: 'CONN {{device}}' },
  { expr: 'wm_cloud_nat_port_alloc_errors', legendFormat: 'PORTERR {{device}}' },
  // A path's status against its SLA (#557): 1 up, 0.5 loss of 1 % or more, 0 down.
  { expr: 'wm_cloud_path_sla_status', legendFormat: 'PATH {{link}}' },
].map((t, i) => ({
  ...panelT.targets[0],
  refId: String.fromCharCode(65 + i),
  ...range,
  ...t,
}));

function dashboard(animated) {
  const panel = clone(panelT);
  panel.title = `Hybrid cloud: Direct Connect and VPN to an AWS transit gateway${animated ? '' : ' (static)'}`;
  panel.gridPos = { h: 26, w: 24, x: 0, y: 0 };
  panel.datasource = PROMETHEUS;
  panel.targets = clone(targets);

  const wm = panel.options.weathermap;
  wm.id = animated ? 'wm-cloud-hybrid' : 'wm-cloud-hybrid-static';
  wm.nodes = clone(nodes);
  wm.links = clone(links);
  for (const l of wm.links) {
    // Blinking is animation: only the animated map does it.
    l.statusBlink = animated;
  }
  wm.settings.link = {
    ...wm.settings.link,
    showAllWithPercentage: false,
    linkDecimals: 1,
    valueMappingMode: 'last',
    // Each tunnel's port label on the outer side of the pair: the upper
    // tunnel's above it, the lower one's below (#557).
    portLabelsOutside: true,
    // Scrub the window to replay the tunnel failover, the brownout and the
    // attachment outage.
    timeline: { enabled: true },
  };
  wm.settings.fontSizing = { ...wm.settings.fontSizing, node: 11, link: 9 };
  // The animation legend stays off: it sits in the bottom-left corner, over
  // the timeline slider's label, when both are on.
  wm.settings.animation = { ...wm.settings.animation, enabled: animated, showLegend: false };
  wm.settings.panel = { ...wm.settings.panel, panelSize: { width: 1460, height: 820 } };
  delete wm.settings.panel.backgroundImage;
  wm.settings.scale = {
    ...wm.settings.scale,
    title: 'Utilization',
    position: { x: 1, y: 62 },
    size: { width: 40, height: 150 },
  };
  // The internet node's border is its loss, which the Utilization scale says
  // nothing of: the status legend names its three colors (#722). It also
  // gains a Degraded row while a tunnel is drawn degraded. Top left, the
  // corner no node or link comes near at any width.
  wm.settings.statusLegend = {
    enabled: true,
    position: { x: 1, y: 1 },
    items: INTERNET_LOSS.map(({ color, label, id }) => ({ color, label, id })),
  };

  const dash = {
    ...tmpl,
    uid: wm.id,
    title: `Cloud Demo — Hybrid cloud, Direct Connect, VPN and VPCs${animated ? '' : ' (static)'}`,
    description:
      "An on-prem data centre connected to an AWS transit gateway over a 10G Direct Connect and a two-tunnel site-to-site VPN, with four VPCs and an egress VPC (NAT gateway, internet gateway, SaaS). Links show throughput, colored by utilization; the internet node is colored by the loss on the path to AWS, and the status legend names its three colors. Every hour: minutes 5-13 VPN tunnel 1 is down and BGP fails over to tunnel 2 (the backup, drawn muted while idle, lights up blue), 20-32 the internet path browns out (loss up to 4.5 %, latency up to about 105 ms) and the tunnels are drawn degraded while their loss is 1 % or more, and 40-46 the data VPC's attachment is down." +
      (animated ? '' : ' The same map with traffic animation off.'),
    tags: ['weathermap', 'demo', 'scenario', 'cloud', 'vpn', 'aws', animated ? 'animation' : 'static'],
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
