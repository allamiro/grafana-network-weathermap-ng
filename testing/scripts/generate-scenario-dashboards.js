#!/usr/bin/env node
/*
 * Generates the scenario demo dashboards in testing/grafana/dashboards/.
 *
 * All four dashboards share one simulated WAN topology, fed by the metrics in
 * testing/exporter/sim/wan.js (wm_link_bps, wm_device_status, wm_latency_ms,
 * wm_packet_loss_pct, wm_link_errors, wm_link_discards, wm_link_status). Each
 * dashboard tells a different story:
 *
 *   wan-utilization   — live utilization, direction/port labels, parallel core
 *                       links (one of them down), VIA-curved long-haul link,
 *                       percent color scale
 *   device-health     — node status coloring: SITE-DFW flaps down, packet-loss
 *                       threshold mappings color the other devices
 *   capacity-planning — 95th-percentile display mode; SITE-ATL's periodically
 *                       saturating link shows where capacity runs out
 *   incident-replay   — timeline slider on; scrub back to replay the SITE-DFW
 *                       outage (the site goes down and its link reads DOWN)
 *
 * Node/link objects follow the current options schema (src/types.ts, v14) —
 * unlike all_dashboards.json, which intentionally stays in the legacy pre-v14
 * format as the migration regression fixture.
 *
 * Regenerate with: node testing/scripts/generate-scenario-dashboards.js
 */

const fs = require('fs');
const path = require('path');

const OUT_DIR = path.join(__dirname, '..', 'grafana', 'dashboards');
const VERSION = 14; // CURRENT_VERSION in src/utils.ts
// Minimum Label Size (#557, #722): the demo maps are wider than a laptop's
// panel, and without it their labels are drawn at 4 to 6 px in a 900 px
// browser. The demos made from these dashboards inherit it.
const MIN_LABEL_PX = 9;

// The Prometheus data source by the uid it is provisioned with
// (testing/grafana/provisioning/datasources/prometheus.yml), not by name: a
// public dashboard runs its queries on the server from the saved JSON, which
// can't look a data source up by name (#578). Every Prometheus demo inherits
// this reference from the dashboards written here.
const PROMETHEUS = { type: 'prometheus', uid: 'prometheus-wm' };

// Background art (rack elevations, floor plan, world map) is served by the
// exporter container, and the URL is resolved by the VIEWER'S BROWSER — so it
// has to be an absolute host:port, not a compose service name.
//
// 8080 is one of the most commonly occupied ports on a developer machine. When
// it is taken, docker compose cannot publish it, the demo maps request an
// origin that answers with something else or nothing at all, and the panels
// render their nodes floating on an empty canvas with no error — the map looks
// broken for a reason nothing on screen explains.
//
// Override the whole base URL to match a remapped exporter port, then
// regenerate:  WM_EXPORTER_URL=http://localhost:8082 node testing/scripts/generate-scenario-dashboards.js
const EXPORTER_URL = (process.env.WM_EXPORTER_URL || 'http://localhost:8080').replace(/\/+$/, '');
const bgImage = (file, extra = {}) => ({
  url: `${EXPORTER_URL}/${file}`,
  fit: 'contain',
  attachToCanvas: true,
  ...extra,
});

// Anchor enum from src/types.ts
const A = { Center: 0, Top: 1, Bottom: 2, Left: 3, Right: 4 };

// ---------------------------------------------------------------------------
// Topology (mirrors simLinks/simDevices in testing/exporter/sim/wan.js)
// ---------------------------------------------------------------------------

const DEVICES = {
  'CORE-A': { pos: [300, 170], icon: 'networking/router' },
  'CORE-B': { pos: [560, 170], icon: 'networking/router' },
  'EDGE-1': { pos: [220, 330], icon: 'networking/switch' },
  'EDGE-2': { pos: [640, 330], icon: 'networking/switch' },
  'SITE-ATL': { pos: [120, 480], icon: 'networking/building' },
  'SITE-DFW': { pos: [330, 480], icon: 'networking/building' },
  'SITE-NYC': { pos: [640, 500], icon: 'networking/building' },
  INET: { pos: [760, 60], icon: 'networking/cloud' },
};

// via: position of a connection node that curves the link.
//
// Every link binds its operational status (wm_link_status, the simulator's
// ifOperStatus), as a real map does: a link that is down has frozen counters,
// so its rate is 0, and without a Status Query it reads as a healthy link
// carrying 0.0 b/s (#722). The simulator takes two of these down
// (testing/exporter/sim/wan.js): Eth-Trunk2 has failed optics and is down for
// good (hardDown), and EDGE-1 <-> SITE-DFW goes down with its site for 2
// minutes of every 10 (incident). Both read DOWN while they are, on every map
// that draws this topology; the others read their traffic, as before.
const LINKS = [
  { id: 'core-a<->core-b/1', a: 'CORE-A', z: 'CORE-B', iface: 'Eth-Trunk1', cap: 10e9, aAnchor: A.Right, zAnchor: A.Left },
  // The trunks leave the same anchors 11 px apart, which put their value
  // pills 7 px over each other: the second is drawn further out (#722). Only
  // this one: the other demos take the first link as their link template.
  { id: 'core-a<->core-b/2', a: 'CORE-A', z: 'CORE-B', iface: 'Eth-Trunk2', cap: 10e9, aAnchor: A.Right, zAnchor: A.Left, offset: 8 },
  { id: 'core-a<->edge-1', a: 'CORE-A', z: 'EDGE-1', iface: 'HundredGigE0/0/1', cap: 10e9, aAnchor: A.Bottom, zAnchor: A.Top },
  { id: 'core-b<->edge-2', a: 'CORE-B', z: 'EDGE-2', iface: 'HundredGigE0/0/2', cap: 10e9, aAnchor: A.Bottom, zAnchor: A.Top },
  { id: 'edge-1<->site-atl', a: 'EDGE-1', z: 'SITE-ATL', iface: 'GigabitEthernet0/1', cap: 1e9, aAnchor: A.Bottom, zAnchor: A.Top },
  { id: 'edge-1<->site-dfw', a: 'EDGE-1', z: 'SITE-DFW', iface: 'GigabitEthernet0/2', cap: 1e9, aAnchor: A.Bottom, zAnchor: A.Top },
  { id: 'edge-2<->site-nyc', a: 'EDGE-2', z: 'SITE-NYC', iface: 'GigabitEthernet0/3', cap: 1e9, aAnchor: A.Bottom, zAnchor: A.Top, via: [760, 420] },
  { id: 'core-b<->inet', a: 'CORE-B', z: 'INET', iface: 'HundredGigE0/0/9', cap: 10e9, aAnchor: A.Top, zAnchor: A.Bottom },
];

// Frame names produced by the Prometheus targets' legendFormat below.
const frameTx = (l) => `${l.id} tx`;
const frameRx = (l) => `${l.id} rx`;
const frameStatus = (d) => `STATUS ${d}`;
const frameLatency = (d) => `LAT ${d}`;
const frameLoss = (d) => `LOSS ${d}`;
const frameErr = (l) => `ERR ${l.id}`;
const frameDisc = (l) => `DISC ${l.id}`;
const frameLinkStatus = (l) => `LINK ${l.id}`;

// ---------------------------------------------------------------------------
// Weathermap object builders (schema: src/types.ts)
// ---------------------------------------------------------------------------

// Bundled plugin icon, referenced the same way the editor's icon picker does.
const icon = (name, size = 32) => ({
  src: `public/plugins/tamirsuliman-weathermap-panel/icons/${name}.svg`,
  name,
  size: { width: size, height: size },
  padding: { vertical: 0, horizontal: 0 },
  drawInside: false,
});

const emptyAnchors = () => ({
  0: { numLinks: 0, numFilledLinks: 0 },
  1: { numLinks: 0, numFilledLinks: 0 },
  2: { numLinks: 0, numFilledLinks: 0 },
  3: { numLinks: 0, numFilledLinks: 0 },
  4: { numLinks: 0, numFilledLinks: 0 },
});

function makeNode(name, opts = {}) {
  return {
    id: `node-${name.toLowerCase().replace(/[^a-z0-9-]/g, '')}`,
    position: opts.position ?? DEVICES[name].pos,
    label: name,
    showLabel: true,
    anchors: emptyAnchors(),
    useConstantSpacing: false,
    compactVerticalLinks: false,
    padding: { vertical: 6, horizontal: 12 },
    colors: {
      font: '#ffffff',
      background: '#22252b',
      border: '#5794F2',
      statusDown: '#F2495C',
    },
    nodeIcon: DEVICES[name]?.icon
      ? icon(DEVICES[name].icon)
      : {
          src: '',
          name: '',
          size: { width: 0, height: 0 },
          padding: { vertical: 0, horizontal: 0 },
          drawInside: false,
        },
    isConnection: false,
    ...opts,
  };
}

function makeConnection(id, position) {
  return {
    ...makeNode('INET', {
      id,
      position,
      label: '',
      showLabel: false,
      nodeIcon: { src: '', name: '', size: { width: 0, height: 0 }, padding: { vertical: 0, horizontal: 0 }, drawInside: false },
    }),
    isConnection: true,
  };
}

const side = (opts) => ({
  bandwidth: 0,
  bandwidthQuery: undefined,
  query: undefined,
  labelOffset: 55,
  anchor: A.Center,
  dashboardLink: '',
  ...opts,
});

function makeLink(id, nodeA, nodeZ, sideA, sideZ, opts = {}) {
  return {
    id,
    nodes: [nodeA, nodeZ],
    sides: { A: side(sideA), Z: side(sideZ) },
    units: 'bps',
    arrows: { width: 8, height: 10, offset: 2 },
    stroke: 6,
    showThroughputPercentage: false,
    ...opts,
  };
}

// Builds nodes + links for the shared topology. Options let each scenario
// tune what is wired up. nodeDashboardLinks maps device name -> dashboard URL
// for drill-down chains.
function buildTopology({
  statusFrames = 'updown',
  withTooltipMetrics = true,
  directionLabels = true,
  showPercent = false,
  nodeDashboardLinks = {},
}) {
  const nodes = {};
  for (const name of Object.keys(DEVICES)) {
    const opts = {};
    if (withTooltipMetrics) {
      opts.tooltipMetrics = [
        { label: 'Latency', query: frameLatency(name), units: 'ms' },
        { label: 'Packet Loss', query: frameLoss(name), units: 'percent' },
      ];
    }
    if (nodeDashboardLinks[name]) {
      opts.dashboardLink = nodeDashboardLinks[name];
      opts.openInSameTab = false;
    }
    if (statusFrames === 'updown') {
      // wm_device_status is 1/0; the default "< 1 = down" rule applies.
      opts.statusQuery = frameStatus(name);
      opts.nodeStatusColorTarget = 'both';
    } else if (statusFrames === 'loss') {
      // Packet loss with threshold mappings: green under 1%, orange 1-50%, red above.
      opts.statusQuery = frameLoss(name);
      opts.nodeStatusColorTarget = 'both';
      opts.statusValueMappings = mappingsOf(LOSS_STATUS);
    }
    nodes[name] = makeNode(name, opts);
  }

  const links = [];
  const connections = [];

  for (const l of LINKS) {
    const nodeA = nodes[l.a];
    const nodeZ = nodes[l.z];

    const sideA = {
      bandwidth: l.cap,
      query: frameTx(l),
      anchor: l.aAnchor,
      portLabel: l.iface,
      ...(directionLabels ? { directionLabel: 'Out' } : {}),
    };
    const sideZ = {
      bandwidth: l.cap,
      query: frameRx(l),
      anchor: l.zAnchor,
      ...(directionLabels ? { directionLabel: 'In' } : {}),
    };
    const linkOpts = {
      showThroughputPercentage: showPercent,
      ...(l.offset !== undefined ? { linkOffset: l.offset } : {}),
      ...(withTooltipMetrics
        ? {
            tooltipMetrics: [
              { label: 'Errors', queryA: frameErr(l), units: 'pps' },
              { label: 'Discards', queryA: frameDisc(l), units: 'pps' },
            ],
          }
        : {}),
      // wm_link_status is 1/0; the default "< 1 = down" rule applies. Both
      // halves of a link through a VIA read the one link's status. Last, where
      // the animated demo used to add it: that map is the link template of
      // the scenario demos, which keep their key order.
      statusQuery: frameLinkStatus(l),
    };

    if (l.via) {
      // Split the link through a connection node, exactly as the editor's
      // "add VIA" does: A-side data on the first half, Z-side data on the second.
      const conn = makeConnection(`conn-${l.id}`, l.via);
      conn.anchors[A.Center].numLinks = 2;
      connections.push(conn);
      links.push(
        makeLink(`link-${l.id}/a`, nodeA, conn, sideA, { anchor: A.Center }, linkOpts),
        makeLink(`link-${l.id}/z`, conn, nodeZ, { anchor: A.Center }, sideZ, linkOpts)
      );
      nodeA.anchors[l.aAnchor].numLinks++;
      nodeZ.anchors[l.zAnchor].numLinks++;
      continue;
    }

    links.push(makeLink(`link-${l.id}`, nodeA, nodeZ, sideA, sideZ, linkOpts));
    nodeA.anchors[l.aAnchor].numLinks++;
    nodeZ.anchors[l.zAnchor].numLinks++;
  }

  return { nodes: [...Object.values(nodes), ...connections], links };
}

function makeWeathermap(id, topology, settingsOverrides = {}) {
  const base = {
    version: VERSION,
    id,
    nodes: topology.nodes,
    links: topology.links,
    scale: [
      { percent: 0, color: '#73BF69' },
      { percent: 40, color: '#FADE2A' },
      { percent: 60, color: '#FF9830' },
      { percent: 80, color: '#F2495C' },
      { percent: 95, color: '#C4162A' },
    ],
    settings: {
      link: {
        spacing: { horizontal: 10, vertical: 5 },
        stroke: { color: 'rgba(204, 204, 220, 0.16)' },
        label: {
          background: '#181b1f',
          border: 'rgba(204, 204, 220, 0.25)',
          font: 'rgb(204, 204, 220)',
        },
        showAllWithPercentage: false,
        valueMappingMode: 'last',
        defaultUnits: 'bps',
        linkDecimals: 1,
        dynamicStroke: { enabled: false, minWidth: 1, maxWidth: 10 },
        flowAnimation: { enabled: false, speed: 2 },
        gradientColor: false,
      },
      fontSizing: { node: 10, link: 8, minOnScreen: MIN_LABEL_PX },
      colorScaleMode: 'percent',
      panel: {
        backgroundColor: '#111217',
        showTimestamp: true,
        panelSize: { width: 900, height: 620 },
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
    },
  };

  // Deep-ish merge for the settings levels the scenarios tweak.
  const merged = { ...base, settings: { ...base.settings, ...settingsOverrides } };
  if (settingsOverrides.statusLegend) {
    merged.settings.statusLegend = settingsOverrides.statusLegend;
  }
  for (const key of ['link', 'scale', 'panel', 'fontSizing']) {
    if (settingsOverrides[key]) {
      merged.settings[key] = { ...base.settings[key], ...settingsOverrides[key] };
    }
  }
  return merged;
}

// ---------------------------------------------------------------------------
// Custom scenario topologies (floor plan, global backbone, multi-hop, LAG,
// rack ports). Simple spec format:
//   nodes: { NAME: { pos, dashboardLink?, statusQuery?, mappings?, label? } }
//   links: [{ frame, a, z, cap, aAnchor?, zAnchor?, offset?, portLabel?, percent? }]
// ---------------------------------------------------------------------------

function buildCustomTopology(nodesSpec, linksSpec) {
  const nodes = {};
  for (const [name, spec] of Object.entries(nodesSpec)) {
    const opts = { position: spec.pos };
    if (spec.label !== undefined) {
      opts.label = spec.label;
    }
    if (spec.icon) {
      opts.nodeIcon = icon(spec.icon, spec.iconSize);
    }
    if (spec.dashboardLink) {
      opts.dashboardLink = spec.dashboardLink;
      opts.openInSameTab = false;
    }
    if (spec.statusQuery) {
      opts.statusQuery = spec.statusQuery;
      opts.nodeStatusColorTarget = spec.colorTarget ?? 'both';
      if (spec.mappings) {
        opts.statusValueMappings = spec.mappings;
      }
    }
    if (spec.tooltipMetrics) {
      opts.tooltipMetrics = spec.tooltipMetrics;
    }
    if (spec.padding) {
      opts.padding = spec.padding;
    }
    if (spec.colors) {
      opts.colors = spec.colors;
    }
    nodes[name] = makeNode(name, opts);
  }

  const links = [];
  const connections = [];
  for (const l of linksSpec) {
    const nodeA = nodes[l.a];
    const nodeZ = nodes[l.z];
    const aAnchor = l.aAnchor ?? A.Center;
    const zAnchor = l.zAnchor ?? A.Center;

    // Power cables carry the server's wattage on both sides.
    const sideA = l.power
      ? { anchor: aAnchor, query: l.powerQuery, bandwidth: l.cap, ...(l.aLabelOffset !== undefined ? { labelOffset: l.aLabelOffset } : {}) }
      : {
          bandwidth: l.cap,
          query: `${l.frame} tx`,
          anchor: aAnchor,
          ...(l.aLabelOffset !== undefined ? { labelOffset: l.aLabelOffset } : {}),
          ...(l.portLabel ? { portLabel: l.portLabel } : {}),
          ...(l.directionLabels ? { directionLabel: 'Out' } : {}),
        };
    const sideZ = l.power
      ? { anchor: zAnchor, query: l.powerQuery, bandwidth: l.cap, ...(l.zLabelOffset !== undefined ? { labelOffset: l.zLabelOffset } : {}) }
      : {
          bandwidth: l.cap,
          query: `${l.frame} rx`,
          anchor: zAnchor,
          ...(l.zLabelOffset !== undefined ? { labelOffset: l.zLabelOffset } : {}),
          ...(l.directionLabels ? { directionLabel: 'In' } : {}),
        };

    if (l.vias && l.vias.length > 0) {
      // Chain the link through connection nodes, as the editor's "add VIA"
      // does: A-side data on the first segment, Z-side on the last, bare
      // connection sides in between.
      const points = l.vias.map((pos, vi) => {
        const conn = makeConnection(`conn-${l.frame}-${vi}`, pos);
        conn.anchors[A.Center].numLinks = 2;
        connections.push(conn);
        return conn;
      });
      const chain = [nodeA, ...points, nodeZ];
      for (let s = 0; s < chain.length - 1; s++) {
        const first = s === 0;
        const last = s === chain.length - 2;
        links.push(
          makeLink(
            `link-${l.frame}/${s}`,
            chain[s],
            chain[s + 1],
            first ? sideA : { anchor: A.Center },
            last ? sideZ : { anchor: A.Center },
            {
              showThroughputPercentage: Boolean(l.percent),
              ...(l.stroke ? { stroke: l.stroke } : {}),
              ...(l.units ? { units: l.units } : {}),
              ...(l.arrowMeetPercent ? { arrowMeetPercent: l.arrowMeetPercent } : {}),
            }
          )
        );
      }
      nodeA.anchors[aAnchor].numLinks++;
      nodeZ.anchors[zAnchor].numLinks++;
      continue;
    }

    links.push(
      makeLink(`link-${l.frame}${l.offset ? `/${l.offset}` : ''}`, nodeA, nodeZ, sideA, sideZ, {
        showThroughputPercentage: Boolean(l.percent),
        ...(l.stroke ? { stroke: l.stroke } : {}),
        ...(l.units ? { units: l.units } : {}),
        ...(l.offset !== undefined ? { linkOffset: l.offset } : {}),
        ...(l.waypoints ? { waypoints: l.waypoints.map(([x, y]) => ({ x, y })) } : {}),
        ...(l.singleDirection ? { singleDirection: true } : {}),
      })
    );
    nodeA.anchors[aAnchor].numLinks++;
    nodeZ.anchors[zAnchor].numLinks++;
  }

  return { nodes: [...Object.values(nodes), ...connections], links };
}

// ---------------------------------------------------------------------------
// Dashboard envelope
// ---------------------------------------------------------------------------

const targetDefaults = (t) => ({ ...t, exemplar: false, instant: false, range: true, interval: '', format: 'time_series' });

const TARGETS = [
  { refId: 'A', expr: 'wm_link_bps', legendFormat: '{{link}} {{direction}}' },
  { refId: 'B', expr: 'wm_device_status', legendFormat: 'STATUS {{device}}' },
  { refId: 'C', expr: 'wm_latency_ms', legendFormat: 'LAT {{device}}' },
  { refId: 'D', expr: 'wm_packet_loss_pct', legendFormat: 'LOSS {{device}}' },
  { refId: 'E', expr: 'wm_link_errors', legendFormat: 'ERR {{link}}' },
  { refId: 'F', expr: 'wm_link_discards', legendFormat: 'DISC {{link}}' },
].map(targetDefaults);

// The link operational status (the simulator's ifOperStatus) that every link
// of the shared WAN topology binds: on the four dashboards that draw it, and
// through them on every demo cloned from the utilization map (the animated,
// drag, polyline and port-label demos, and the per-data-source copies, where
// the bridge writes the same LINK series to every backend).
const LINK_STATUS_TARGET = targetDefaults({ refId: 'G', expr: 'wm_link_status', legendFormat: 'LINK {{link}}' });

// Only the rack board consumes wm_port_status frames; keep the extra query
// off every other dashboard.
const PORT_STATUS_TARGET = targetDefaults({ refId: 'G', expr: 'wm_port_status', legendFormat: 'PORT {{port}}' });

// Device-qualified variant for the multi-device rack: two switches both have
// a Gi0/1, so frames must carry the device name to stay unique.
const RACK_CABLING_TARGET = targetDefaults({
  refId: 'H',
  expr: 'wm_port_status{device=~"R-RTR|R-FW|R-SW1|R-SW2|SRV-1|SRV-2|SRV-3|SAN-1|NAS-1|PDU-A|PDU-B"}',
  legendFormat: 'PORT {{device}} {{port}}',
});

const POWER_TARGET = targetDefaults({ refId: 'I', expr: 'wm_power_watts', legendFormat: 'PWR {{device}} {{feed}}' });

function makeDashboard({ uid, title, description, weathermap, refresh = '10s', timeFrom = 'now-1h', extraTargets = [], height = 22 }) {
  return {
    annotations: { list: [] },
    editable: true,
    graphTooltip: 0,
    links: [],
    refresh,
    schemaVersion: 39,
    tags: ['weathermap-demo'],
    templating: { list: [] },
    time: { from: timeFrom, to: 'now' },
    timepicker: {},
    timezone: '',
    title,
    description,
    uid,
    version: 1,
    panels: [
      {
        datasource: PROMETHEUS,
        gridPos: { h: height, w: 24, x: 0, y: 0 },
        id: 1,
        title,
        type: 'tamirsuliman-weathermap-panel',
        targets: [...TARGETS, ...extraTargets],
        options: { weathermap },
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------

// What each wm_port_status value means on the rack port board and the color
// it gives a port: the ports' Threshold Mappings and the rows of the status
// legend that names the colors are both made from this list.
const PORT_STATUS = [
  { value: 0, color: '#F2495C', label: 'down', id: 'leg-down' },
  { value: 1, color: '#73BF69', label: 'up', id: 'leg-up' },
  { value: 2, color: '#55575c', label: 'admin-disabled', id: 'leg-disabled' },
];

// The same for the rack elevations (rack cabling, the interactive rack and,
// cloned from the first, layer visibility), where the nodes are ports, NICs,
// PSU inlets and PDU outlets: a port is up or down, an inlet or an outlet
// powered or off.
const RACK_STATUS = [
  { value: 0, color: '#F2495C', label: 'down / off', id: 'leg-down' },
  { value: 1, color: '#73BF69', label: 'up / powered', id: 'leg-up' },
  { value: 2, color: '#55575c', label: 'admin-disabled', id: 'leg-disabled' },
];

// And for device health, where a device takes the color of its packet loss
// (wm_packet_loss_pct): each threshold and the range it starts.
const LOSS_STATUS = [
  { value: 0, color: '#73BF69', label: 'loss < 1%', id: 'leg-loss-low' },
  { value: 1, color: '#FF9830', label: 'loss 1\u201350%', id: 'leg-loss-some' },
  { value: 50, color: '#F2495C', label: 'loss \u2265 50%', id: 'leg-loss-heavy' },
];

// A status list as a node's Threshold Mappings, and as the rows of the
// status legend that names its colors (#722), in the order given: a color on
// a map that no legend names is a guess, and the row's label is also what the
// node's tooltip reads as its Status.
const mappingsOf = (statuses) => statuses.map(({ value, color }) => ({ value, color }));
const legendRows = (statuses, order = statuses.map((st) => st.value)) =>
  order.map((value) => {
    const { color, label, id } = statuses.find((st) => st.value === value);
    return { color, label, id };
  });

// Rack port-status nodes: 24 access ports in two rows of 12 on the switch
// faceplate drawn by the exporter's /rack.svg, plus the two 10G uplinks.
function buildRackPorts() {
  const nodesSpec = {};
  const mappings = mappingsOf(PORT_STATUS);
  for (let p = 1; p <= 24; p++) {
    const row = p <= 12 ? 0 : 1;
    const col = (p - 1) % 12;
    nodesSpec[`P${p}`] = {
      label: String(p),
      pos: [212 + col * 40, 225 + row * 45],
      statusQuery: `PORT Gi1/0/${p}`,
      mappings,
      colorTarget: 'background',
      padding: { horizontal: 8, vertical: 5 },
    };
  }
  nodesSpec['T1'] = {
    label: 'T1',
    pos: [700, 225],
    statusQuery: 'PORT Te1/1/1',
    mappings,
    colorTarget: 'background',
    padding: { horizontal: 8, vertical: 5 },
  };
  nodesSpec['T2'] = {
    label: 'T2',
    pos: [700, 270],
    statusQuery: 'PORT Te1/1/2',
    mappings,
    colorTarget: 'background',
    padding: { horizontal: 8, vertical: 5 },
  };
  return buildCustomTopology(nodesSpec, []);
}


// Multi-device rack cabling (cabling side): port/NIC/PSU/outlet nodes placed
// on the faceplates drawn by /rack2.svg (1100x1010, a 28U rack at 32 px per U,
// see rack2SVG in testing/exporter/svg.js), network cables dressed through
// the cable managers and the left channel, power cords to the PDU-A/PDU-B
// strips.
function buildRackCabling() {
  const mappings = mappingsOf(RACK_STATUS);
  const pad = { horizontal: 5, vertical: 3 };
  const framePort = (dev, port) => `PORT ${dev} ${port}`;
  const nodesSpec = {};
  const port = (name, label, dev, portId, x, y) => {
    nodesSpec[name] = {
      label,
      pos: [x, y],
      statusQuery: framePort(dev, portId),
      mappings,
      colorTarget: 'background',
      padding: pad,
      // Muted border so port markers don't compete with the traffic links.
      colors: { font: '#e6e9ef', background: '#22252b', border: '#39445a', statusDown: '#F2495C' },
    };
  };

  // 1U router and firewall: 4 ports each.
  for (let p = 1; p <= 4; p++) {
    port(`RTR-P${p}`, String(p), 'R-RTR', `Ge0/${p}`, 400 + p * 50, 146);
    port(`FW-P${p}`, String(p), 'R-FW', `P${p}`, 400 + p * 50, 210);
  }
  // Two 1U access switches: 8 ports each.
  for (let p = 1; p <= 8; p++) {
    port(`SW1-P${p}`, String(p), 'R-SW1', `Gi0/${p}`, 378 + p * 42, 274);
    port(`SW2-P${p}`, String(p), 'R-SW2', `Gi0/${p}`, 378 + p * 42, 338);
  }
  // Servers: two NICs, iLO, and dual PSU inlets (A/B feeds). SRV-1 and SRV-3
  // are 2U, SRV-2 is 1U with a single supply.
  const srvY = { 'SRV-1': 482, 'SRV-2': 530, 'SRV-3': 586 };
  for (const [srv, y] of Object.entries(srvY)) {
    const key = srv.replace('-', '');
    port(`${key}-ETH0`, 'eth0', srv, 'eth0', 530, y);
    port(`${key}-ETH1`, 'eth1', srv, 'eth1', 585, y);
    port(`${key}-ILO`, 'ilo', srv, 'ilo', 640, y);
    if (srv === 'SRV-2') {
      port(`${key}-PSUA`, 'A', srv, 'psu-a', 740, y);
    } else {
      port(`${key}-PSUA`, 'A', srv, 'psu-a', 700, y);
      port(`${key}-PSUB`, 'B', srv, 'psu-b', 740, y);
    }
  }
  // 2U SAN: one FC port per controller, dual PSUs.
  port('SAN-FCA', 'fc', 'SAN-1', 'fc-a', 600, 690);
  port('SAN-FCB', 'fc', 'SAN-1', 'fc-b', 600, 722);
  port('SAN-PSUA', 'A', 'SAN-1', 'psu-a', 700, 722);
  port('SAN-PSUB', 'B', 'SAN-1', 'psu-b', 740, 722);
  // 4U NAS: two 10G ports (eth1 unpatched) and dual PSUs.
  port('NAS-ETH0', 'eth0', 'NAS-1', 'eth0', 500, 846);
  port('NAS-ETH1', 'eth1', 'NAS-1', 'eth1', 550, 846);
  port('NAS-PSUA', 'A', 'NAS-1', 'psu-a', 700, 846);
  port('NAS-PSUB', 'B', 'NAS-1', 'psu-b', 740, 846);
  // Two vertical PDUs (A = UPS-backed, B = utility), 12 C13 outlets each.
  for (let o = 1; o <= 12; o++) {
    port(`PDUA-O${o}`, String(o), 'PDU-A', `outlet${o}`, 898, 190 + 60 * (o - 1));
    port(`PDUB-O${o}`, String(o), 'PDU-B', `outlet${o}`, 998, 190 + 60 * (o - 1));
  }

  // Cables are polylines laid out the way they are dressed in a real rack.
  // A network cable drops out of its port into the cable manager below the
  // device, runs left to its own lane in the cable channel, down the channel,
  // and along its server's row into the NIC; crossings happen only inside a
  // manager or the channel, never over a port. Its two value labels sit on
  // that last run, `aFromZ` and `zFromZ` px from the NIC. A power cord leaves
  // its outlet sideways into the gap between the rack and the PDUs and turns
  // into the PSU inlet from above or below, never across an outlet; its one
  // label sits `at` px along the cord from the outlet.
  const pathLength = (pts) =>
    pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
  const pos = (name) => nodesSpec[name].pos;
  const labelOffset = (pts, fromEnd) => Math.round((200 * fromEnd) / pathLength(pts));
  const cable = (frame, a, z, waypoints, aFromZ, zFromZ, cap = 1e9) => {
    const pts = [pos(a), ...waypoints, pos(z)];
    const length = pathLength(pts);
    return {
      frame,
      a,
      z,
      cap,
      stroke: 4,
      ...(waypoints.length > 0 ? { waypoints } : {}),
      aLabelOffset: labelOffset(pts, length - aFromZ),
      zLabelOffset: labelOffset(pts, zFromZ),
    };
  };
  // Power flows one way (PDU -> device), so the outlet is the A side and the
  // arrows lead from the feed into the PSU inlet. The cord carries one reading.
  const cord = (device, feed, outlet, inlet, waypoints, at) => ({
    frame: `pwr-${device}-${feed}`,
    a: outlet,
    z: inlet,
    power: true,
    powerQuery: `PWR ${device} ${feed}`,
    cap: 1100,
    units: 'watt',
    stroke: 3,
    singleDirection: true,
    waypoints,
    aLabelOffset: labelOffset([pos(outlet), ...waypoints, pos(inlet)], at),
  });
  const linksSpec = [
    // Trunks: router to firewall and SW1 to SW2 straight through the manager
    // between them; firewall to SW1 around through the channel.
    cable('rtr:1<->fw:1', 'RTR-P1', 'FW-P1', [], 40, 24, 10e9),
    cable('fw:2<->sw1:1', 'FW-P2', 'SW1-P1', [[500, 240], [160, 240], [160, 298], [420, 298]], 562, 144, 10e9),
    cable('sw1:8<->sw2:8', 'SW1-P8', 'SW2-P8', [], 40, 24, 10e9),
    // Switch-to-server and storage runs through the left channel.
    cable('sw1:2<->srv1:eth0', 'SW1-P2', 'SRV1-ETH0', [[462, 307], [172, 307], [172, 482]], 200, 80),
    // SRV-2 is 1U: its run comes in along the top edge, clear of its name.
    cable('sw1:3<->srv2:eth0', 'SW1-P3', 'SRV2-ETH0', [[504, 316], [186, 316], [186, 516], [530, 516]], 204, 94),
    cable('sw2:2<->srv3:eth0', 'SW2-P2', 'SRV3-ETH0', [[462, 362], [200, 362], [200, 586]], 200, 80),
    // SRV-1's second NIC runs under eth0 and turns up into eth1.
    cable('sw2:3<->srv1:eth1', 'SW2-P3', 'SRV1-ETH1', [[504, 371], [214, 371], [214, 500], [585, 500]], 223, 105),
    cable('sw2:4<->nas:eth0', 'SW2-P4', 'NAS-ETH0', [[546, 380], [228, 380], [228, 846]], 190, 70),
    // Power: PDU-A feeds every A inlet, PDU-B every B inlet, each from the
    // outlet at the device's height. SRV-2 has a single supply; SRV-3's A
    // cord sits in PDU-A's dead outlet 8.
    cord('SRV-1', 'a', 'PDUA-O6', 'SRV1-PSUA', [[812, 490], [812, 464], [700, 464]], 53),
    cord('SRV-1', 'b', 'PDUB-O6', 'SRV1-PSUB', [[948, 490], [948, 512], [740, 512]], 185),
    cord('SRV-2', 'a', 'PDUA-O7', 'SRV2-PSUA', [[812, 550], [812, 530]], 53),
    cord('SRV-3', 'a', 'PDUA-O8', 'SRV3-PSUA', [[700, 610]], 53),
    cord('SRV-3', 'b', 'PDUB-O8', 'SRV3-PSUB', [[948, 610], [948, 570], [740, 570]], 203),
    cord('SAN-1', 'a', 'PDUA-O10', 'SAN-PSUA', [[812, 730], [812, 706], [700, 706]], 53),
    cord('SAN-1', 'b', 'PDUB-O10', 'SAN-PSUB', [[948, 730], [948, 748], [740, 748]], 181),
    cord('NAS-1', 'a', 'PDUA-O12', 'NAS-PSUA', [[812, 850], [812, 826], [700, 826]], 53),
    cord('NAS-1', 'b', 'PDUB-O12', 'NAS-PSUB', [[948, 850], [948, 870], [740, 870]], 183),
  ];

  return buildCustomTopology(nodesSpec, linksSpec);
}

// Variant of the rack-cabling topology with the #179 dense-map rendering
// features enabled: hover highlight, label collision
// avoidance, zoom-dependent labels, a status legend, and emphasized PSU
// labels. Requires plugin >= 1.5.12.
// Link types (#268, plugin >= 1.8.3): the power cords are Power links, one
// way from the outlet by their type alone (no Single Direction of their
// own), the 10G trunks Fiber and the server runs Copper. The status legend
// lists them.
function buildInteractiveRack() {
  const topo = buildRackCabling();
  for (const n of topo.nodes) {
    if (n.label === 'A' || n.label === 'B') {
      n.fontSize = 11;
      n.fontBold = true;
    }
  }
  for (const l of topo.links) {
    if (l.id.startsWith('link-pwr-')) {
      l.type = 'power';
      delete l.singleDirection;
    } else {
      l.type = l.sides.A.bandwidth >= 10e9 ? 'fiber' : 'copper';
    }
  }
  return topo;
}

const dashboards = [
  makeDashboard({
    uid: 'wm-wan-utilization',
    title: 'WAN Demo — Utilization',
    description:
      'Live WAN utilization: parallel core links (Eth-Trunk2 has failed optics and reads DOWN), VIA-curved long-haul to SITE-NYC, direction and port labels, percent color scale. Every link has a Status Query: EDGE-1 <-> SITE-DFW reads DOWN while its site is down, about 2 minutes of every 10. Click a SITE node to drill down into its building floor plan. Data is simulated by testing/exporter.',
    weathermap: makeWeathermap(
      'wm-wan-utilization',
      buildTopology({
        statusFrames: 'updown',
        withTooltipMetrics: true,
        directionLabels: true,
        nodeDashboardLinks: {
          'SITE-ATL': '/d/wm-floorplan',
          'SITE-DFW': '/d/wm-floorplan',
          'SITE-NYC': '/d/wm-floorplan',
        },
      })
    ),
    extraTargets: [LINK_STATUS_TARGET],
  }),
  makeDashboard({
    uid: 'wm-device-health',
    title: 'WAN Demo — Device Health',
    description:
      'Node status coloring: SITE-DFW flaps down every ~10 minutes (down = red via the default <1 rule on the utilization map; here all devices are colored by packet-loss threshold mappings: green <1%, orange 1-50%, red above). The status legend under the Link Load scale names the three colors. Hover nodes for latency/packet-loss tooltips.',
    weathermap: makeWeathermap(
      'wm-device-health',
      buildTopology({ statusFrames: 'loss', withTooltipMetrics: true, directionLabels: false }),
      {
        scale: { title: 'Link Load' },
        // The devices' colors are their packet loss, which the Link Load
        // scale above says nothing of: the status legend names them (#722).
        // Under the scale, the two keys in one column down the left edge,
        // beside the map on a wide panel and left of CORE-A's link to EDGE-1
        // on a 900 px browser.
        statusLegend: { enabled: true, position: { x: 1, y: 37 }, items: legendRows(LOSS_STATUS) },
      }
    ),
    extraTargets: [LINK_STATUS_TARGET],
  }),
  makeDashboard({
    uid: 'wm-capacity-planning',
    title: 'WAN Demo — Capacity Planning (p95)',
    description:
      'Link values show the 95th percentile over the selected range instead of the live value. EDGE-1 <-> SITE-ATL saturates for ~90s every 7 minutes — visible here long after the burst has passed. Throughput is displayed as percent of provisioned bandwidth.',
    weathermap: makeWeathermap(
      'wm-capacity-planning',
      buildTopology({ statusFrames: 'updown', withTooltipMetrics: true, directionLabels: false, showPercent: true }),
      {
        link: { valueMappingMode: 'p95', showAllWithPercentage: true },
        scale: { title: 'p95 Load' },
      }
    ),
    extraTargets: [LINK_STATUS_TARGET],
    timeFrom: 'now-3h',
  }),
  makeDashboard({
    uid: 'wm-incident-replay',
    title: 'WAN Demo — Incident Replay (timeline)',
    description:
      'Timeline slider is enabled: drag it to scrub through the range and replay the SITE-DFW outage — for ~2 minutes every 10 minutes the site goes down and its link, EDGE-1 <-> SITE-DFW, reads DOWN from its Status Query (its traffic collapses to zero), then both recover.',
    weathermap: makeWeathermap(
      'wm-incident-replay',
      buildTopology({ statusFrames: 'updown', withTooltipMetrics: true, directionLabels: true }),
      {
        link: { timeline: { enabled: true } },
        scale: { title: 'Utilization' },
      }
    ),
    extraTargets: [LINK_STATUS_TARGET],
    refresh: '30s',
  }),
  makeDashboard({
    uid: 'wm-global-backbone',
    title: 'WAN Demo — Global Backbone (map background)',
    description:
      'Intercontinental links between the USA, Europe, and the Middle East drawn over a world-map background that pans/zooms with the map. Click NYC to drill into the regional WAN.',
    weathermap: makeWeathermap(
      'wm-global-backbone',
      buildCustomTopology(
        {
          // Positions calibrated to the equirectangular world-map background.
          NYC: { pos: [228, 200], dashboardLink: '/d/wm-wan-utilization', statusQuery: 'STATUS NYC', icon: 'flags/us', iconSize: 26 },
          LON: { pos: [432, 165], statusQuery: 'STATUS LON', icon: 'flags/gb', iconSize: 26 },
          FRA: { pos: [478, 196], statusQuery: 'STATUS FRA', icon: 'flags/de', iconSize: 26 },
          DXB: { pos: [590, 252], statusQuery: 'STATUS DXB', icon: 'flags/ae', iconSize: 26 },
        },
        [
          { frame: 'nyc<->lon', a: 'NYC', z: 'LON', cap: 100e9, portLabel: 'TAT-14', directionLabels: true },
          { frame: 'nyc<->fra', a: 'NYC', z: 'FRA', cap: 100e9, portLabel: 'AC-2', directionLabels: true },
          // Intercontinental cables only: London and Frankfurt sit too close on
          // a world map for a link between them to carry readable labels.
          // EIG runs by sea (Bay of Biscay, Gibraltar, Suez, the Red Sea),
          // which keeps it apart from SMW-5, drawn overland.
          {
            frame: 'lon<->dxb',
            a: 'LON',
            z: 'DXB',
            cap: 100e9,
            portLabel: 'EIG-1',
            directionLabels: true,
            // Bay of Biscay, Gibraltar, off Algeria, south of Sicily, Port
            // Said, Suez, the Red Sea (x = 435 + 2.8 * lon, y = 336 - 3.36 * lat).
            waypoints: [
              [410, 186],
              [417, 215],
              [452, 208],
              [477, 217],
              [526, 230],
              [529, 243],
              [552, 291],
            ],
          },
          { frame: 'fra<->dxb', a: 'FRA', z: 'DXB', cap: 100e9, portLabel: 'SMW-5', directionLabels: true },
        ]
      ),
      {
        panel: {
          backgroundImage: bgImage('worldmap.svg'),
        },
        link: { labelCollision: true },
        scale: { title: 'Backbone Load' },
      }
    ),
  }),
  makeDashboard({
    uid: 'wm-floorplan',
    title: 'WAN Demo — Building Floor Plan',
    description:
      'Devices placed over a building/server-room floor plan that moves with the map (Background → Move With Map). Click RACK1-TOR to drill down into its rack port diagram.',
    weathermap: makeWeathermap(
      'wm-floorplan',
      buildCustomTopology(
        {
          'FW-1': { pos: [180, 165], statusQuery: 'STATUS FW-1', icon: 'networking/firewall' },
          'SW-CORE': { pos: [600, 170], statusQuery: 'STATUS SW-CORE', icon: 'networking/switch' },
          'RACK1-TOR': { pos: [470, 440], statusQuery: 'STATUS RACK1-TOR', dashboardLink: '/d/wm-rack-ports', icon: 'networking/switch' },
          'RACK2-TOR': { pos: [730, 440], statusQuery: 'STATUS RACK2-TOR', icon: 'networking/switch', dashboardLink: '/d/wm-rack-cabling' },
          STORAGE: { pos: [470, 520], statusQuery: 'STATUS STORAGE', icon: 'networking/file-server' },
        },
        [
          // Its FW-1 value in the corridor between the two rooms: at the
          // default it sat on the MDF room's wall (#722).
          { frame: 'fw<->sw', a: 'FW-1', z: 'SW-CORE', cap: 10e9, portLabel: 'Gi0/0', aLabelOffset: 69 },
          { frame: 'sw<->rack1', a: 'SW-CORE', z: 'RACK1-TOR', cap: 10e9, portLabel: 'Te1/0/1' },
          // Through a bend in the server room, so it comes down right of the
          // plan's "Rack Row 2" text: straight, the line and its value ran
          // over that text (#722).
          { frame: 'sw<->rack2', a: 'SW-CORE', z: 'RACK2-TOR', cap: 10e9, portLabel: 'Te1/0/2', vias: [[790, 230]] },
          // Its SW-CORE value a little further along, in the corridor below
          // the server room: at the default it sat on that room's wall (#722).
          { frame: 'sw<->storage', a: 'SW-CORE', z: 'STORAGE', cap: 10e9, portLabel: 'Te1/0/3', aLabelOffset: 74 },
        ]
      ),
      {
        panel: {
          backgroundImage: bgImage('floorplan.svg'),
        },
        // A short legend in the top-left corner: above the building on a
        // 900 px browser (the plan is drawn the panel's full width, with a
        // band above it) and left of it on a wide one. Full height, it ran
        // down over the MDF / Entrance room on a narrow panel, and at this
        // height with 11 px labels its last row still met the building's
        // outer wall at 900 px (#722).
        scale: { title: 'Link Load', size: { width: 30, height: 56 }, fontSizing: { title: 12, threshold: 10 } },
      }
    ),
  }),
  makeDashboard({
    uid: 'wm-rack-ports',
    extraTargets: [PORT_STATUS_TARGET],
    title: 'WAN Demo — Rack Port Status',
    description:
      'A switch faceplate drawn as the background with each port as a status-colored node: green = up, red = down (ports 7 and 19 are unpatched; port 13 flaps every ~5 minutes), gray = admin-disabled (23/24). T1/T2 are the 10G uplinks. The status legend names the colors.',
    weathermap: {
      ...makeWeathermap('wm-rack-ports', buildRackPorts(), {
        panel: {
          backgroundImage: bgImage('rack.svg'),
        },
        fontSizing: { node: 9, link: 8, minOnScreen: MIN_LABEL_PX },
        // The port colors are status colors (the ports' Threshold Mappings),
        // so the status legend is the one that explains them (#722). Up
        // first, then the two states to look for. Top left: in the band
        // above the rack on a 900 px browser and in the gutter left of it on
        // a wide one.
        statusLegend: {
          enabled: true,
          position: { x: 1, y: 1 },
          items: legendRows(PORT_STATUS, [1, 0, 2]),
        },
        scale: { title: '' },
      }),
      // No color scale: the board has no links, so a link load scale colors
      // nothing on it. It used to be a "Load" legend sized 0 x 0, which hid
      // its swatches and left five percent ranges that explained nothing. A
      // scale with no thresholds and no title draws nothing.
      scale: [],
    },
    refresh: '10s',
  }),
  makeDashboard({
    uid: 'wm-multihop',
    title: 'WAN Demo — Multi-hop Path (VIAs)',
    description:
      'One long-haul DC interconnect routed through three VIA points, exactly as double-click VIA editing produces: the A-side value rides the first segment, the Z-side value the last.',
    weathermap: makeWeathermap(
      'wm-multihop',
      buildCustomTopology(
        {
          'DC-WEST': { pos: [120, 300], statusQuery: 'STATUS DC-WEST', icon: 'networking/server' },
          'DC-EAST': { pos: [780, 300], statusQuery: 'STATUS DC-EAST', icon: 'networking/server' },
        },
        [
          {
            frame: 'dc-west<->dc-east',
            a: 'DC-WEST',
            z: 'DC-EAST',
            cap: 100e9,
            vias: [
              [300, 150],
              [450, 420],
              [620, 180],
            ],
            directionLabels: true,
            portLabel: 'HundredGigE0/1/0',
          },
        ]
      ),
      { scale: { title: 'Path Load' } }
    ),
  }),
  makeDashboard({
    uid: 'wm-parallel-lag',
    title: 'WAN Demo — Parallel Links (LAG members)',
    description:
      'A three-member LAG between the aggregation pair, spread apart with Link Offset (-14 / 0 / +14) so each member is individually visible with its own query, port label, and utilization percentage.',
    weathermap: makeWeathermap(
      'wm-parallel-lag',
      buildCustomTopology(
        {
          'AGG-A': { pos: [250, 300], statusQuery: 'STATUS AGG-A', icon: 'networking/switch' },
          'AGG-B': { pos: [650, 300], statusQuery: 'STATUS AGG-B', icon: 'networking/switch' },
        },
        [
          { frame: 'agg-a<->agg-b/1', a: 'AGG-A', z: 'AGG-B', cap: 10e9, offset: -14, portLabel: 'TenGigE0/0/1', percent: true, aAnchor: A.Right, zAnchor: A.Left },
          { frame: 'agg-a<->agg-b/2', a: 'AGG-A', z: 'AGG-B', cap: 10e9, offset: 0, portLabel: 'TenGigE0/0/2', percent: true, aAnchor: A.Right, zAnchor: A.Left },
          { frame: 'agg-a<->agg-b/3', a: 'AGG-A', z: 'AGG-B', cap: 10e9, offset: 14, portLabel: 'TenGigE0/0/3', percent: true, aAnchor: A.Right, zAnchor: A.Left },
        ]
      ),
      { scale: { title: 'Member Load' } }
    ),
  }),
  makeDashboard({
    uid: 'wm-rack-cabling',
    title: 'WAN Demo — Rack Cabling (28U elevation)',
    description:
      'Elevation of one 28U rack, cabling side, laid out like a company rack diagram: fiber patch panel, edge router, firewall and two access switches with cable managers, an out-of-band console server, 1U and 2U servers, a KVM drawer, a 2U SAN array, a 4U NAS and a UPS, fed by redundant PDU-A/PDU-B strips. Every port, NIC, PSU inlet and outlet is a status-colored node (the status legend names the colors); network cables run through the managers and the left channel with live traffic, power cords carry each feed\u2019s live wattage. SW1 port 5 is down, SRV-2 lost its standby NIC, and SRV-3\u2019s A cord sits in PDU-A\u2019s dead outlet 8, so its whole draw is on the B feed.',
    weathermap: makeWeathermap('wm-rack-cabling', buildRackCabling(), {
      panel: {
        backgroundImage: bgImage('rack2.svg'),
        panelSize: { width: 1100, height: 1010 },
      },
      fontSizing: { node: 8, link: 7, minOnScreen: MIN_LABEL_PX },
      // The ports', inlets' and outlets' colors are status colors, which the
      // Load % scale says nothing of: the status legend names them (#722).
      // Top left, as on the interactive rack: in the band above the rack on a
      // 900 px browser and the gutter left of it on a wide one. The layer
      // visibility demo, cloned from this map, takes it too.
      statusLegend: { enabled: true, position: { x: 1, y: 1 }, items: legendRows(RACK_STATUS, [1, 0, 2]) },
      // Bottom left, as on the interactive rack: in the band below the rack
      // on a 900 px browser and the gutter left of it on a wide one. Halfway
      // down the left edge it covered the U numbers on a narrow panel (#722).
      scale: { title: 'Load %', position: { x: 1, y: 90 }, size: { width: 38, height: 110 }, fontSizing: { title: 12, threshold: 10 } },
    }),
    extraTargets: [RACK_CABLING_TARGET, POWER_TARGET],
    refresh: '10s',
    // Tall enough for a band above and below the rack on a narrow panel that
    // the two legends fit in, as the interactive rack is.
    height: 31,
  }),
  makeDashboard({
    uid: 'wm-rack-interactive',
    title: 'WAN Demo — Interactive Rack View',
    description:
      'The rack-cabling topology with the dense-map readability features enabled (plugin >= 1.5.12): hover a cable to highlight its whole path and fade the rest; power cables render as true one-way flows into the PSU inlets; value labels de-overlap automatically and hide when zoomed out two steps; a built-in status legend explains the colors; the PSU inlet labels are bold for emphasis. Each cable has a link type (plugin >= 1.8.3): dashed Fiber trunks, Copper server runs and one-way Power cords, each with its letter marker, listed under the status legend.',
    weathermap: makeWeathermap('wm-rack-interactive', buildInteractiveRack(), {
      panel: {
        backgroundImage: bgImage('rack2.svg'),
        panelSize: { width: 1100, height: 1010 },
      },
      link: { hoverHighlight: true, labelCollision: true, labelHideZoom: 2 },
      statusLegend: {
        enabled: true,
        // Top left, in the band above the rack on a narrow panel (900 px:
        // the rack is drawn to the panel's width, so it leaves room above
        // and below it) and in the gutter left of the rack on a wide one.
        // Halfway down the left edge it covered the cable run and the U
        // numbers on a narrow panel.
        position: { x: 1, y: 1 },
        items: legendRows(RACK_STATUS, [1, 0, 2]),
        linkTypes: true,
      },
      fontSizing: { node: 8, link: 7, minOnScreen: MIN_LABEL_PX },
      // Bottom left, in the band below the rack on a narrow panel and the
      // gutter on a wide one, as the status legend is at the top. Short
      // enough to end above the rack's own key line (up, down / off...) on a
      // 900 px browser (#722).
      scale: { title: 'Load %', position: { x: 1, y: 90 }, size: { width: 38, height: 110 }, fontSizing: { title: 12, threshold: 10 } },
    }),
    extraTargets: [RACK_CABLING_TARGET, POWER_TARGET],
    refresh: '10s',
    // Three rows taller than the rack-cabling demo, so the bands above and
    // below the rack on a narrow panel are deep enough for the two legends.
    height: 31,
  }),
];

for (const d of dashboards) {
  const file = path.join(OUT_DIR, `${d.uid}.json`);
  fs.writeFileSync(file, JSON.stringify(d, null, 2) + '\n');
  console.log(`wrote ${path.relative(process.cwd(), file)}`);
}
