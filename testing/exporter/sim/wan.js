'use strict';

// The original demo series: the legacy wm_bandwidth_data test series, the
// simulated WAN (links, devices, incident replay) and the rack port/power
// status used by the rack and floor-plan demos.

const gm = require('../lib/gomath');
const { SECOND, MINUTE, diurnal, inWindow } = require('./common');

const maxBandwidth = 1000000;
const constantBandwidth = 700000; // 0.7 * maxBandwidth

// A simulated WAN link. Traffic is a diurnal sine wave (compressed so a full
// "day" passes within a dashboard hour) plus Perlin noise, scaled to the
// link's capacity. Utilization is asymmetric per direction (txBase vs rxBase).
//   saturates: periodically pushed to ~100% (capacity planning / red scale)
//   incident:  traffic collapses while the flapping device is down (incident replay)
//   hardDown:  link is operationally down: status 0, counters frozen (rate = 0)
const simLinks = [
  // Parallel core links.
  {
    link: 'core-a<->core-b/1',
    device: 'CORE-A',
    peer: 'CORE-B',
    iface: 'Eth-Trunk1',
    capacity: 10e9,
    txBase: 0.45,
    rxBase: 0.3,
  },
  // Failed optics: operationally down, so its counters are frozen — like a
  // real interface, rate() is exactly 0 while wm_link_status reports 0.
  {
    link: 'core-a<->core-b/2',
    device: 'CORE-A',
    peer: 'CORE-B',
    iface: 'Eth-Trunk2',
    capacity: 10e9,
    txBase: 0.25,
    rxBase: 0.4,
    hardDown: true,
  },
  // Core to edge.
  {
    link: 'core-a<->edge-1',
    device: 'CORE-A',
    peer: 'EDGE-1',
    iface: 'HundredGigE0/0/1',
    capacity: 10e9,
    txBase: 0.35,
    rxBase: 0.25,
  },
  {
    link: 'core-b<->edge-2',
    device: 'CORE-B',
    peer: 'EDGE-2',
    iface: 'HundredGigE0/0/2',
    capacity: 10e9,
    txBase: 0.3,
    rxBase: 0.35,
  },
  // Edge to sites.
  {
    link: 'edge-1<->site-atl',
    device: 'EDGE-1',
    peer: 'SITE-ATL',
    iface: 'GigabitEthernet0/1',
    capacity: 1e9,
    txBase: 0.55,
    rxBase: 0.35,
    saturates: true,
  },
  {
    link: 'edge-1<->site-dfw',
    device: 'EDGE-1',
    peer: 'SITE-DFW',
    iface: 'GigabitEthernet0/2',
    capacity: 1e9,
    txBase: 0.4,
    rxBase: 0.25,
    incident: true,
  },
  {
    link: 'edge-2<->site-nyc',
    device: 'EDGE-2',
    peer: 'SITE-NYC',
    iface: 'GigabitEthernet0/3',
    capacity: 1e9,
    txBase: 0.5,
    rxBase: 0.45,
  },
  // Internet uplink.
  {
    link: 'core-b<->inet',
    device: 'CORE-B',
    peer: 'INET',
    iface: 'HundredGigE0/0/9',
    capacity: 10e9,
    txBase: 0.2,
    rxBase: 0.6,
  },
  // LAG members between the aggregation pair (parallel-links demo).
  {
    link: 'agg-a<->agg-b/1',
    device: 'AGG-A',
    peer: 'AGG-B',
    iface: 'TenGigE0/0/1',
    capacity: 10e9,
    txBase: 0.5,
    rxBase: 0.35,
  },
  {
    link: 'agg-a<->agg-b/2',
    device: 'AGG-A',
    peer: 'AGG-B',
    iface: 'TenGigE0/0/2',
    capacity: 10e9,
    txBase: 0.35,
    rxBase: 0.45,
  },
  {
    link: 'agg-a<->agg-b/3',
    device: 'AGG-A',
    peer: 'AGG-B',
    iface: 'TenGigE0/0/3',
    capacity: 10e9,
    txBase: 0.15,
    rxBase: 0.2,
  },
  // Long-haul between datacenters (multi-hop VIA demo).
  {
    link: 'dc-west<->dc-east',
    device: 'DC-WEST',
    peer: 'DC-EAST',
    iface: 'HundredGigE0/1/0',
    capacity: 100e9,
    txBase: 0.4,
    rxBase: 0.3,
  },
  // Server-room links (floor-plan demo).
  { link: 'fw<->sw', device: 'FW-1', peer: 'SW-CORE', iface: 'Gi0/0', capacity: 10e9, txBase: 0.3, rxBase: 0.45 },
  {
    link: 'sw<->rack1',
    device: 'SW-CORE',
    peer: 'RACK1-TOR',
    iface: 'Te1/0/1',
    capacity: 10e9,
    txBase: 0.4,
    rxBase: 0.25,
  },
  {
    link: 'sw<->rack2',
    device: 'SW-CORE',
    peer: 'RACK2-TOR',
    iface: 'Te1/0/2',
    capacity: 10e9,
    txBase: 0.25,
    rxBase: 0.35,
  },
  {
    link: 'sw<->storage',
    device: 'SW-CORE',
    peer: 'STORAGE',
    iface: 'Te1/0/3',
    capacity: 10e9,
    txBase: 0.55,
    rxBase: 0.6,
  },
  // Global backbone (world-map demo): USA <-> Europe <-> Middle East.
  { link: 'nyc<->lon', device: 'NYC', peer: 'LON', iface: 'TAT-14', capacity: 100e9, txBase: 0.45, rxBase: 0.35 },
  { link: 'nyc<->fra', device: 'NYC', peer: 'FRA', iface: 'AC-2', capacity: 100e9, txBase: 0.3, rxBase: 0.4 },
  { link: 'lon<->fra', device: 'LON', peer: 'FRA', iface: 'PEB-1', capacity: 100e9, txBase: 0.25, rxBase: 0.25 },
  { link: 'lon<->dxb', device: 'LON', peer: 'DXB', iface: 'EIG-1', capacity: 100e9, txBase: 0.5, rxBase: 0.3 },
  { link: 'fra<->dxb', device: 'FRA', peer: 'DXB', iface: 'SMW-5', capacity: 100e9, txBase: 0.35, rxBase: 0.45 },
  // In-rack cables (rack-cabling demo): router/firewall/switch trunks and
  // switch-to-server NIC runs inside one rack.
  { link: 'rtr:1<->fw:1', device: 'R-RTR', peer: 'R-FW', iface: 'Ge0/1', capacity: 10e9, txBase: 0.35, rxBase: 0.45 },
  { link: 'fw:2<->sw1:1', device: 'R-FW', peer: 'R-SW1', iface: 'P2', capacity: 10e9, txBase: 0.35, rxBase: 0.4 },
  { link: 'sw1:8<->sw2:8', device: 'R-SW1', peer: 'R-SW2', iface: 'Gi0/8', capacity: 10e9, txBase: 0.25, rxBase: 0.3 },
  {
    link: 'sw1:2<->srv1:eth0',
    device: 'R-SW1',
    peer: 'SRV-1',
    iface: 'Gi0/2',
    capacity: 1e9,
    txBase: 0.4,
    rxBase: 0.55,
  },
  {
    link: 'sw1:3<->srv2:eth0',
    device: 'R-SW1',
    peer: 'SRV-2',
    iface: 'Gi0/3',
    capacity: 1e9,
    txBase: 0.3,
    rxBase: 0.45,
  },
  {
    link: 'sw2:2<->srv3:eth0',
    device: 'R-SW2',
    peer: 'SRV-3',
    iface: 'Gi0/2',
    capacity: 1e9,
    txBase: 0.55,
    rxBase: 0.65,
  },
  {
    link: 'sw2:3<->srv1:eth1',
    device: 'R-SW2',
    peer: 'SRV-1',
    iface: 'Gi0/3',
    capacity: 1e9,
    txBase: 0.1,
    rxBase: 0.15,
  },
  {
    link: 'sw2:4<->nas:eth0',
    device: 'R-SW2',
    peer: 'NAS-1',
    iface: 'Gi0/4',
    capacity: 1e9,
    txBase: 0.35,
    rxBase: 0.6,
  },
];

const simDevices = [
  'CORE-A',
  'CORE-B',
  'EDGE-1',
  'EDGE-2',
  'SITE-ATL',
  'SITE-DFW',
  'SITE-NYC',
  'INET',
  'AGG-A',
  'AGG-B',
  'DC-WEST',
  'DC-EAST',
  'FW-1',
  'SW-CORE',
  'RACK1-TOR',
  'RACK2-TOR',
  'STORAGE',
  'NYC',
  'LON',
  'FRA',
  'DXB',
  'R-RTR',
  'R-FW',
  'R-SW1',
  'R-SW2',
  'SRV-1',
  'SRV-2',
  'SRV-3',
  'SAN-1',
  'NAS-1',
  'PDU-A',
  'PDU-B',
];

// SITE-DFW flaps: down for ~2 minutes out of every 10 (drives node status
// coloring and, via the incident flag above, the incident-replay dashboard).
const flapPeriod = 10 * MINUTE;
const flapDown = 2 * MINUTE;
const flappingDevice = 'SITE-DFW';

// SITE-ATL saturation event: ~90 seconds of near-line-rate every 7 minutes.
const satPeriod = 7 * MINUTE;
const satBurst = 90 * SECOND;

// Port map for the rack demo: RACK1-TOR's 24 access ports + 2 uplinks.
// Ports 7 and 19 are hard down (unpatched), port 13 flaps on a 5-minute
// cycle, ports 23/24 are admin-disabled, everything else is up.
const rackDevice = 'RACK1-TOR';
const portFlapPeriod = 5 * MINUTE;
const portFlapDown = 90 * SECOND;

function register(reg) {
  // Original test series, kept for the legacy DEV dashboard: two gauges of
  // one family, told apart by their constant "type" label.
  const bandwidth = reg.gaugeVec('wm_bandwidth_data', 'Test data for the weathermap plugin.', ['type']);

  const linkBps = reg.gaugeVec('wm_link_bps', 'Simulated link throughput in bits per second.', [
    'link',
    'device',
    'peer',
    'interface',
    'direction',
  ]);
  const linkErrors = reg.gaugeVec('wm_link_errors', 'Simulated link input errors per second.', ['link']);
  const linkDiscards = reg.gaugeVec('wm_link_discards', 'Simulated link discards per second.', ['link']);
  const deviceStatus = reg.gaugeVec('wm_device_status', 'Simulated device status (1 = up, 0 = down).', ['device']);
  const latencyMs = reg.gaugeVec('wm_latency_ms', 'Simulated device round-trip latency in milliseconds.', ['device']);
  const packetLossPct = reg.gaugeVec('wm_packet_loss_pct', 'Simulated device packet loss percentage.', ['device']);
  const linkStatus = reg.gaugeVec(
    'wm_link_status',
    'Simulated link operational status, like ifOperStatus (1 = up, 0 = down).',
    ['link']
  );
  const portStatus = reg.gaugeVec(
    'wm_port_status',
    'Simulated switch port status (0 = down, 1 = up, 2 = admin-disabled).',
    ['device', 'port']
  );
  const powerWatts = reg.gaugeVec(
    'wm_power_watts',
    'Simulated server power draw in watts per feed (rack-cabling demo).',
    ['device', 'feed']
  );

  function simulateLegacy(p, step) {
    const val = (p.noise1D(step / 100) + 0.5) * maxBandwidth;
    bandwidth.set(['varied'], val);
    bandwidth.set(['constant'], constantBandwidth);
  }

  function simulate(p, step, nowMs) {
    const day = diurnal(gm, nowMs);
    const deviceDown = inWindow(nowMs, flapPeriod, flapDown);

    simLinks.forEach((l, li) => {
      // Independent noise streams per link/direction, roughly [0.75, 1.25].
      const noiseTx = 1 + 0.5 * p.noise2D(step / 80, li);
      const noiseRx = 1 + 0.5 * p.noise2D(step / 80, li + 100);

      let tx = l.txBase * day * noiseTx * l.capacity;
      let rx = l.rxBase * day * noiseRx * l.capacity;

      // Staggered micro-bursts (~45s every 13 min, offset per link) so the
      // map keeps changing like a real enterprise network.
      if (inWindow(nowMs - li * 97 * SECOND, 13 * MINUTE, 45 * SECOND)) {
        tx *= 1.6;
        rx *= 1.4;
      }

      if (l.saturates && inWindow(nowMs, satPeriod, satBurst)) {
        tx = 0.97 * l.capacity;
      }

      // Real-world semantics: a down interface stops counting, so its rate
      // is exactly zero — the historical graph shows the collapse and then
      // flatlines, exactly what SNMP ifOperStatus + counters would produce.
      // This covers both permanently-down links and links whose device is
      // down during an incident window.
      let linkUp = 1;
      if (l.hardDown || (l.incident && deviceDown)) {
        linkUp = 0;
        tx = 0;
        rx = 0;
      }
      linkStatus.set([l.link], linkUp);

      linkBps.set([l.link, l.device, l.peer, l.iface, 'tx'], Math.min(tx, l.capacity));
      linkBps.set([l.link, l.device, l.peer, l.iface, 'rx'], Math.min(rx, l.capacity));

      // Errors/discards stay near zero except when a link runs hot.
      const util = Math.max(tx, rx) / l.capacity;
      const errRate = Math.max(0, (util - 0.85) * 200) * Math.abs(p.noise1D(step / 30 + li));
      linkErrors.set([l.link], errRate);
      linkDiscards.set([l.link], errRate * 2.5);
    });

    simDevices.forEach((d, di) => {
      let status = 1;
      let latency = 8 + 20 * Math.abs(p.noise1D(step / 60 + di * 10));
      let loss = 0.5 * Math.abs(p.noise1D(step / 45 + di * 20));

      if (d === flappingDevice && deviceDown) {
        status = 0;
        latency = 0;
        loss = 100;
      }

      deviceStatus.set([d], status);
      latencyMs.set([d], latency);
      packetLossPct.set([d], loss);
    });
  }

  function simulatePorts(nowMs) {
    const portFlapping = inWindow(nowMs, portFlapPeriod, portFlapDown);
    for (let p = 1; p <= 24; p++) {
      const port = 'Gi1/0/' + p;
      let status = 1;
      if (p === 7 || p === 19) {
        status = 0;
      } else if (p === 13 && portFlapping) {
        status = 0;
      } else if (p === 23 || p === 24) {
        status = 2;
      }
      portStatus.set([rackDevice, port], status);
    }
    // 10G uplinks to the core switch.
    portStatus.set([rackDevice, 'Te1/1/1'], 1);
    portStatus.set([rackDevice, 'Te1/1/2'], 1);

    // Multi-device rack (rack-cabling demo): SW1 port 5 is hard down, SRV-2's
    // standby NIC is down, SRV-3's iLO is unreachable, PDU-A outlet 8 is off.
    for (let p = 1; p <= 8; p++) {
      portStatus.set(['R-SW1', 'Gi0/' + p], p === 5 ? 0 : 1);
      portStatus.set(['R-SW2', 'Gi0/' + p], 1);
    }
    for (let p = 1; p <= 4; p++) {
      portStatus.set(['R-RTR', 'Ge0/' + p], 1);
      portStatus.set(['R-FW', 'P' + p], 1);
    }
    for (const srv of ['SRV-1', 'SRV-2', 'SRV-3']) {
      portStatus.set([srv, 'eth0'], 1);
      portStatus.set([srv, 'eth1'], srv === 'SRV-2' ? 0 : 1);
      portStatus.set([srv, 'ilo'], srv === 'SRV-3' ? 0 : 1);
      // Dual power feeds: psu-a on PDU-A, psu-b on PDU-B. SRV-3's A feed is
      // plugged into PDU-A's dead outlet 8, so its full draw shifts to the B
      // feed — the redundancy story on the rack-cabling dashboard.
      const total = 280 + 140 * Math.abs(gm.sin(nowMs / 900000 + srv.length));
      let psuA = 1;
      const psuB = 1;
      let wattsA = total * 0.55;
      let wattsB = total * 0.45;
      if (srv === 'SRV-3') {
        psuA = 0;
        wattsA = 0;
        wattsB = total;
      }
      // SRV-2 has a single supply (diversity in the demo rack); the others
      // are dual-fed from PDU-A and PDU-B.
      if (srv === 'SRV-2') {
        wattsA = total;
      }
      portStatus.set([srv, 'psu-a'], psuA);
      powerWatts.set([srv, 'a'], wattsA);
      if (srv !== 'SRV-2') {
        portStatus.set([srv, 'psu-b'], psuB);
        powerWatts.set([srv, 'b'], wattsB);
      }
    }
    // NAS-1: eth0 to R-SW2, eth1 left unpatched (admin-disabled), dual PSUs
    // sharing a steadier load than the servers.
    portStatus.set(['NAS-1', 'eth0'], 1);
    portStatus.set(['NAS-1', 'eth1'], 2);
    portStatus.set(['NAS-1', 'psu-a'], 1);
    portStatus.set(['NAS-1', 'psu-b'], 1);
    const nas = 420 + 60 * Math.abs(gm.sin(nowMs / 1200000));
    powerWatts.set(['NAS-1', 'a'], nas * 0.5);
    powerWatts.set(['NAS-1', 'b'], nas * 0.5);
    // SAN-1: both controllers' FC ports up, dual PSUs.
    portStatus.set(['SAN-1', 'fc-a'], 1);
    portStatus.set(['SAN-1', 'fc-b'], 1);
    portStatus.set(['SAN-1', 'psu-a'], 1);
    portStatus.set(['SAN-1', 'psu-b'], 1);
    const san = 520 + 50 * Math.abs(gm.sin(nowMs / 1500000 + 1));
    powerWatts.set(['SAN-1', 'a'], san * 0.5);
    powerWatts.set(['SAN-1', 'b'], san * 0.5);
    // PDU outlets: PDU-A's outlet 8 (SRV-3's A feed) is off.
    for (let o = 1; o <= 12; o++) {
      portStatus.set(['PDU-A', 'outlet' + o], o === 8 ? 0 : 1);
      portStatus.set(['PDU-B', 'outlet' + o], 1);
    }
  }

  return { simulateLegacy, simulate, simulatePorts };
}

module.exports = { register };
