'use strict';

// Simulated BGP neighbor telemetry for the "BGP Neighbor Map" demo (#294).
//
// These series are emitted with vendor-neutral names on purpose: in production
// you normalize each platform's raw metric (Cisco cbgpPeer2State, Juniper
// jnxBgpM2PeerState, standard bgpPeerState, or gNMI session-state) into exactly
// this shape with a Prometheus recording rule, so the same dashboards work
// across a mixed Cisco/Juniper/F5/gNMI fleet. The `vendor` label here only
// exists so the demo can show that heterogeneity on one map.
//
// Label set is shared by every bgp_* metric so they join cleanly:
//   node_name    local router
//   peer         neighbor short name (also used as the map's Z node)
//   peer_ip      neighbor address
//   peer_as      neighbor ASN
//   afi          address family (ipv4 / ipv6)
//   session_type ebgp / ibgp
//   vendor       cisco / juniper / f5   (illustrative only)

const gm = require('../lib/gomath');
const { SECOND, MINUTE, inWindow } = require('./common');

const bgpLabels = ['node_name', 'peer', 'peer_ip', 'peer_as', 'afi', 'session_type', 'vendor'];

// BGP FSM states, matching the SNMP bgpPeerState / cbgpPeer2State enum so the
// demo's raw-state series behaves exactly like real gear.
const bgpIdle = 1;
const bgpConnect = 2;
const bgpActive = 3;
const bgpEstablished = 6;

// A small but realistic dual-stack network: local AS 65001 with two Cisco route
// reflectors (CORE1/CORE2), two Juniper border routers (EDGE1/EDGE2), and an F5
// injecting VIP routes over iBGP. eBGP to two upstream transits and one IX peer,
// in both IPv4 and IPv6. One transit session flaps; one sits near its prefix
// limit. rxPfx/txPfx: prefixes received/advertised in steady state; limit:
// max-prefix limit (0 = none); flaps: the session drops periodically (down
// demo: ✕ + blink); hardDown: permanently down (always-visible dropped peer).
const simBGPSessions = [
  // iBGP core / route reflection (AS65001)
  {
    local: 'CORE1',
    peer: 'CORE2',
    peerIP: '10.0.0.2',
    peerAS: '65001',
    afi: 'ipv4',
    typ: 'ibgp',
    vendor: 'cisco',
    rxPfx: 2100,
    txPfx: 2100,
  },
  {
    local: 'CORE1',
    peer: 'EDGE1',
    peerIP: '10.0.0.11',
    peerAS: '65001',
    afi: 'ipv4',
    typ: 'ibgp',
    vendor: 'cisco',
    rxPfx: 960000,
    txPfx: 2100,
  },
  {
    local: 'CORE2',
    peer: 'EDGE2',
    peerIP: '10.0.0.12',
    peerAS: '65001',
    afi: 'ipv4',
    typ: 'ibgp',
    vendor: 'cisco',
    rxPfx: 951000,
    txPfx: 2100,
  },
  {
    local: 'CORE1',
    peer: 'LB1',
    peerIP: '10.0.0.20',
    peerAS: '65001',
    afi: 'ipv4',
    typ: 'ibgp',
    vendor: 'f5',
    rxPfx: 12,
    txPfx: 2100,
  },
  // eBGP borders (IPv4)
  {
    local: 'EDGE1',
    peer: 'TRANSIT-A',
    peerIP: '203.0.113.1',
    peerAS: '64500',
    afi: 'ipv4',
    typ: 'ebgp',
    vendor: 'juniper',
    rxPfx: 958000,
    txPfx: 2050,
    limit: 1100000,
  },
  {
    local: 'EDGE2',
    peer: 'TRANSIT-B',
    peerIP: '198.51.100.1',
    peerAS: '64501',
    afi: 'ipv4',
    typ: 'ebgp',
    vendor: 'juniper',
    rxPfx: 951000,
    txPfx: 2050,
    limit: 1100000,
    flaps: true,
  },
  {
    local: 'EDGE1',
    peer: 'PEER-X',
    peerIP: '203.0.113.9',
    peerAS: '64502',
    afi: 'ipv4',
    typ: 'ebgp',
    vendor: 'juniper',
    rxPfx: 5200,
    txPfx: 2050,
    limit: 20000,
  },
  // Permanently-down eBGP peer so the "neighbor down" treatment (✕ badges +
  // DOWN labels + blink) is always visible on the map, like the WAN demo's
  // hard-down trunk.
  {
    local: 'EDGE2',
    peer: 'PEER-Y',
    peerIP: '198.51.100.9',
    peerAS: '64503',
    afi: 'ipv4',
    typ: 'ebgp',
    vendor: 'juniper',
    rxPfx: 0,
    txPfx: 0,
    limit: 20000,
    hardDown: true,
  },
  // eBGP borders (IPv6, parallel links)
  {
    local: 'EDGE1',
    peer: 'TRANSIT-A',
    peerIP: '2001:db8:113::1',
    peerAS: '64500',
    afi: 'ipv6',
    typ: 'ebgp',
    vendor: 'juniper',
    rxPfx: 195000,
    txPfx: 400,
    limit: 300000,
  },
  {
    local: 'EDGE2',
    peer: 'TRANSIT-B',
    peerIP: '2001:db8:64::1',
    peerAS: '64501',
    afi: 'ipv6',
    typ: 'ebgp',
    vendor: 'juniper',
    rxPfx: 193000,
    txPfx: 400,
    limit: 300000,
    flaps: true,
  },
];

// One transit session flaps: down ~90s out of every 8 minutes, so the map shows
// a dropped neighbor (✕ + blink + DOWN) most of the time it's watched.
const bgpFlapPeriod = 8 * MINUTE;
const bgpFlapDown = 90 * SECOND;

function register(reg) {
  const sessionUp = reg.gaugeVec(
    'bgp_session_up',
    "Normalized BGP session state (1 = Established, 0 = down). In production this is a recording rule over the vendor's session-state metric.",
    bgpLabels
  );
  const sessionState = reg.gaugeVec(
    'bgp_session_state',
    'Raw BGP FSM state like SNMP bgpPeerState (idle=1 connect=2 active=3 opensent=4 openconfirm=5 established=6).',
    bgpLabels
  );
  const prefixesReceived = reg.gaugeVec(
    'bgp_prefixes_received',
    'Prefixes received (accepted) from the neighbor.',
    bgpLabels
  );
  const prefixesAdvertised = reg.gaugeVec('bgp_prefixes_advertised', 'Prefixes advertised to the neighbor.', bgpLabels);
  const prefixLimit = reg.gaugeVec(
    'bgp_prefix_limit',
    'Configured max-prefix limit for the neighbor (0 = unset).',
    bgpLabels
  );
  const sessionUptime = reg.gaugeVec(
    'bgp_session_uptime_seconds',
    'Seconds since the session last reached Established (0 while down).',
    bgpLabels
  );
  const peerFlaps = reg.gaugeVec(
    'bgp_peer_flaps_total',
    'Cumulative session flaps observed for the neighbor.',
    bgpLabels
  );

  // The time of the first update: uptimes and flap counts run from it.
  let bootMs = null;

  return function simulateBGP(step, nowMs) {
    if (bootMs === null) {
      bootMs = nowMs;
    }
    const flapNow = inWindow(nowMs, bgpFlapPeriod, bgpFlapDown);
    // Position (ms) inside the current flap period, for uptime/flap counts.
    const posMs = nowMs % bgpFlapPeriod;
    // Flaps counted since the exporter booted, so it reads like a real,
    // slowly-growing counter rather than periods-since-1970.
    const flapsSoFar = Math.trunc((nowMs - bootMs) / bgpFlapPeriod);

    simBGPSessions.forEach((s, si) => {
      const lv = [s.local, s.peer, s.peerIP, s.peerAS, s.afi, s.typ, s.vendor];
      const limit = s.limit || 0;

      const down = (s.flaps && flapNow) || s.hardDown;
      let state = bgpEstablished;
      let up = 1;
      // Stable sessions: since exporter start (whole seconds, like Go's Unix()).
      let uptime = Math.floor(nowMs / 1000) - Math.floor(bootMs / 1000);
      let flaps = 0;

      if (s.hardDown) {
        // A peer that never comes up: stuck in Idle/Active, no routes.
        state = bgpIdle;
        up = 0;
        uptime = 0;
      } else if (s.flaps) {
        flaps = flapsSoFar;
        if (down) {
          // Cycle through the pre-Established FSM states while down.
          switch (Math.trunc(posMs / 30000) % 3) {
            case 0:
              state = bgpActive;
              break;
            case 1:
              state = bgpConnect;
              break;
            default:
              state = bgpIdle;
          }
          up = 0;
          uptime = 0;
        } else {
          // Uptime resets after each flap: seconds since the down window ended.
          uptime = Math.trunc((posMs - bgpFlapDown) / 1000);
          if (uptime < 0) {
            uptime = 0;
          }
        }
      }

      sessionUp.set(lv, up);
      sessionState.set(lv, state);
      prefixLimit.set(lv, limit);
      sessionUptime.set(lv, uptime);
      peerFlaps.set(lv, flaps);

      if (up === 0) {
        // A dropped session withdraws its routes.
        prefixesReceived.set(lv, 0);
        prefixesAdvertised.set(lv, 0);
        return;
      }

      // Slow drift so the prefix counts look alive (full tables wobble by a
      // few hundred routes as the DFZ churns).
      const wobble = 1 + 0.002 * gm.sin((2 * Math.PI * step) / 180 + si);
      prefixesReceived.set(lv, gm.round(s.rxPfx * wobble));
      prefixesAdvertised.set(lv, s.txPfx);
    });
  };
}

module.exports = { register };
