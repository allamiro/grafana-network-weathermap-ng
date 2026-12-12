'use strict';

// Simulated internet exchange (IX) for the IX demo dashboards (#557), as
// Northwind (AS64500), a regional ISP, maps its peering edge. Its core
// (NW-CORE) feeds two border routers. NW-BR1 has a 100G port on the IX's
// switch IX-SW-1, a 2x100G private interconnect (PNI) to STREAMCO and 100G
// of transit from TRANSIT-A; NW-BR2 a 100G port on IX-SW-2, a 100G PNI to
// CLOUDNINE and 100G of transit from TRANSIT-B. Each border router has a BGP
// session with both of the IX's route servers, RS1 and RS2, which carry the
// routes of every member that peers through them. The IX publishes its
// members' port traffic to members, so the map also shows the other ten
// members' ports, at their port speeds, and the fabric between the two
// switches. Every link is named A<->Z, with A on the IX switch for the
// fabric's ports and on Northwind's side otherwise; direction "a-z" is what A
// sends to Z.
//
// Traffic follows a residential day, as an eyeball network sees it: one hour
// is one simulated day (minute m is hour 0.4 m), quiet at 04:00 and busiest
// between 20:00 and 22:00, with a short burst every 12 minutes, staggered per
// member. Content members mostly send; eyeball members mostly receive.
//
// Three events repeat every hour, on fixed minutes of the hour:
//   - minutes 12 to 17: GAMEHOST's port (2x10G) goes down, a failed line
//     card. What Northwind exchanged with GAMEHOST goes over transit;
//   - minutes 28 to 34: a member leaks a full table to the route servers,
//     which pass it on. The prefixes Northwind receives from each route
//     server climb from about 112k past its max-prefix limit of 200k, and at
//     minute 28.4 all four route-server sessions are torn down. Northwind's
//     IX ports keep only their bilateral peers' traffic; everything it
//     exchanged with the route servers' members moves to transit. At minute
//     34 the IX has filtered the leak, the sessions come back up and the
//     traffic returns;
//   - every evening peak (about minutes 49 to 57): METRO-ISP's 100G port
//     can't take what the content networks send it. It runs at 98.5 % and
//     drops the rest.

const gm = require('../lib/gomath');
const { SECOND, MINUTE, HOUR, inWindow, interpDay } = require('./common');

// BGP FSM states (bgpPeerState).
const bgpIdle = 1;
const bgpEstablished = 6;

// One member of the IX besides Northwind: the switch its port is on, the port
// speed, its peak traffic to and from the IX (b/s), and what Northwind
// receives from it over the IX at its peak (toNw, route-server routes; 0 for
// the PNI peers, whose traffic to Northwind goes over the PNI). bilateral:
// Northwind also peers with it bilaterally over the IX.
const member = (m) => ({ toNw: 0, bilateral: false, ...m });
const ixMembers = [
  member({ id: 'streamco', sw: 'ix-sw-1', port: 400e9, peakIn: 18e9, peakOut: 262e9 }),
  member({ id: 'cdn-edge', sw: 'ix-sw-1', port: 200e9, peakIn: 11e9, peakOut: 121e9, toNw: 40e9 }),
  member({ id: 'socialnet', sw: 'ix-sw-1', port: 100e9, peakIn: 9e9, peakOut: 58e9, toNw: 22e9 }),
  member({ id: 'hosting-one', sw: 'ix-sw-1', port: 40e9, peakIn: 9e9, peakOut: 16e9, toNw: 5e9 }),
  member({ id: 'uni-net', sw: 'ix-sw-1', port: 10e9, peakIn: 4.5e9, peakOut: 3.5e9, toNw: 1e9 }),
  member({ id: 'metro-isp', sw: 'ix-sw-2', port: 100e9, peakIn: 106e9, peakOut: 9e9, toNw: 1.5e9, bilateral: true }),
  member({ id: 'mobile-one', sw: 'ix-sw-2', port: 100e9, peakIn: 55e9, peakOut: 8e9, toNw: 2e9, bilateral: true }),
  member({ id: 'gamehost', sw: 'ix-sw-2', port: 20e9, peakIn: 3e9, peakOut: 9e9, toNw: 4e9 }),
  member({ id: 'anycast-dns', sw: 'ix-sw-2', port: 10e9, peakIn: 1.1e9, peakOut: 1.2e9, toNw: 0.3e9 }),
  member({ id: 'cloudnine', sw: 'ix-sw-2', port: 100e9, peakIn: 12e9, peakOut: 52e9 }),
];

// A residential day, hour by hour (0 = midnight), as a fraction of the peak.
const ixResidentialDay = [
  0.8, 0.62, 0.47, 0.37, 0.32, 0.3, 0.33, 0.4, 0.48, 0.55, 0.6, 0.63, 0.66, 0.67, 0.68, 0.7, 0.73, 0.77, 0.82, 0.89,
  0.96, 1.0, 0.97, 0.9,
];

// The fault windows, as minutes of the hour.
const ixPortDownFrom = 12.0; // GAMEHOST's port
const ixPortDownTo = 17.0;
const ixLeakFrom = 28.0; // the leak reaches Northwind
const ixTripAt = 28.4; // max-prefix tears the sessions down
const ixSessionsBack = 34.0; // the sessions re-establish
const ixTableLoad = 0.5; // minutes to receive the full table again

const ixPortDownMember = 'gamehost';

// Route-server sessions: Northwind's limit on what it accepts, what it
// receives normally, and what it advertises (its customers' prefixes). The
// leak takes the received count past the limit, to ixLeakPrefixes, in the
// 0.4 minutes from ixLeakFrom to ixTripAt (exactly 0.4: 28.4 - 28 in float64
// is not, and the values follow the Go exporter's, which folded it exactly).
const ixMaxPrefix = 200e3;
const ixRsPrefixes = 112e3;
const ixLeakPrefixes = ixMaxPrefix + 1e3; // reached as the sessions trip
const ixLeakRise = ixLeakPrefixes - ixRsPrefixes;
const ixTripAfter = 0.4; // ixTripAt - ixLeakFrom
const ixAdvertised = 1850;
const ixTransitMax = 98.5e9; // 0.985 * 100e9

function register(reg) {
  const linkBps = reg.gaugeVec(
    'wm_ix_link_bps',
    'Simulated IX port, PNI and transit throughput in bits per second (direction a-z or z-a).',
    ['link', 'direction']
  );
  const linkUp = reg.gaugeVec('wm_ix_link_up', 'Simulated IX link operational status (1 = up, 0 = down).', ['link']);
  const linkDiscardsPps = reg.gaugeVec(
    'wm_ix_link_discards_pps',
    'Simulated output discards on the sending end of an IX port, in packets per second.',
    ['link', 'direction']
  );
  const bgpPrefixes = reg.gaugeVec(
    'wm_ix_bgp_prefixes',
    'Simulated prefixes on a route-server BGP session (direction advertised or received).',
    ['session', 'direction']
  );
  const bgpUp = reg.gaugeVec('wm_ix_bgp_up', 'Simulated route-server BGP session state (1 = Established, 0 = down).', [
    'session',
  ]);
  const bgpState = reg.gaugeVec(
    'wm_ix_bgp_state',
    'Simulated raw BGP FSM state of a route-server session, like bgpPeerState (1 = idle ... 6 = established).',
    ['session']
  );

  return function simulateIX(p, step, nowMs) {
    const m = (nowMs % HOUR) / 60000;
    const day = interpDay(ixResidentialDay, (24 * m) / 60);
    const portDown = m >= ixPortDownFrom && m < ixPortDownTo;
    const rsDown = m >= ixTripAt && m < ixSessionsBack;
    // While the sessions come back, the routes (and the traffic) return
    // with the table.
    let rsShare = 1;
    if (rsDown) {
      rsShare = 0;
    } else if (m >= ixSessionsBack && m < ixSessionsBack + ixTableLoad) {
      rsShare = (m - ixSessionsBack) / ixTableLoad;
    }

    const set = (link, dir, v) => linkBps.set([link, dir], v);
    const noise = (seed) => 1 + 0.1 * p.noise2D(step / 60, seed);

    // Northwind's traffic over the IX, to transit and over each PNI. "in" is
    // what Northwind receives, "out" what it sends (about 15 % of in).
    let ixIn = 0;
    let ixOut = 0;
    let transitIn = 72e9 * day * noise(1700);
    let transitOut = 13e9 * day * noise(1701);
    const swOut = { 'ix-sw-1': 0, 'ix-sw-2': 0 };

    ixMembers.forEach((mb, mi) => {
      const link = mb.sw + '<->' + mb.id;
      const seed = mi * 11 + 1800;
      let burst = 1;
      if (inWindow(nowMs - mi * 67 * SECOND, 12 * MINUTE, 40 * SECOND)) {
        burst = 1.25;
      }
      let inBps = mb.peakIn * day * noise(seed) * burst;
      let out = mb.peakOut * day * noise(seed + 1) * burst;
      let toNw = mb.toNw * day * noise(seed + 2) * burst;
      let fromNw = 0.15 * toNw;
      const down = portDown && mb.id === ixPortDownMember;
      if (!mb.bilateral) {
        // Without the route servers, Northwind and this member have no
        // routes to each other over the IX: their traffic takes transit.
        const moved = toNw * (1 - rsShare);
        out -= moved;
        transitIn += moved;
        inBps -= fromNw * (1 - rsShare);
        transitOut += fromNw * (1 - rsShare);
        toNw *= rsShare;
        fromNw *= rsShare;
      }
      if (down) {
        transitIn += toNw;
        transitOut += fromNw;
        inBps = 0;
        out = 0;
        toNw = 0;
        fromNw = 0;
      }
      ixIn += toNw;
      ixOut += fromNw;
      linkUp.set([link], down ? 0 : 1);
      // A port carries at most about 98.5 % of its rate; past that the
      // switch drops what it can't send (1,000-byte packets on average).
      const carried = Math.min(inBps, 0.985 * mb.port * (1 + 0.003 * p.noise1D(step / 6 + seed)));
      let discards = Math.max(0, inBps - carried) / 8000;
      if (carried > 0.9 * mb.port) {
        discards += ((300 * (carried / mb.port - 0.9)) / 0.1) * Math.abs(p.noise1D(step / 9 + seed));
      }
      out = Math.min(out, 0.985 * mb.port);
      set(link, 'a-z', carried);
      set(link, 'z-a', out);
      linkDiscardsPps.set([link, 'a-z'], discards);
      linkDiscardsPps.set([link, 'z-a'], 0);
      swOut[mb.sw] += out;
    });

    // Northwind's two IX ports share its IX traffic, 55/45.
    const ports = [
      { link: 'nw-br1<->ix-sw-1', br: 'nw-br1', sw: 'ix-sw-1', share: 0.55 },
      { link: 'nw-br2<->ix-sw-2', br: 'nw-br2', sw: 'ix-sw-2', share: 0.45 },
    ];
    const brIn = { 'nw-br1': 0, 'nw-br2': 0 };
    const brOut = { 'nw-br1': 0, 'nw-br2': 0 };
    ports.forEach((pt, pi) => {
      const inBps = ixIn * pt.share * (1 + 0.03 * p.noise1D(step / 20 + pi));
      const out = ixOut * pt.share;
      linkUp.set([pt.link], 1);
      set(pt.link, 'a-z', out);
      set(pt.link, 'z-a', inBps);
      linkDiscardsPps.set([pt.link, 'a-z'], 0);
      linkDiscardsPps.set([pt.link, 'z-a'], 0);
      brIn[pt.br] += inBps;
      brOut[pt.br] += out;
      swOut[pt.sw] += out;
    });

    // The fabric: about 40 % of what each switch's members send crosses to
    // the other switch.
    linkUp.set(['ix-sw-1<->ix-sw-2'], 1);
    set('ix-sw-1<->ix-sw-2', 'a-z', 0.4 * swOut['ix-sw-1']);
    set('ix-sw-1<->ix-sw-2', 'z-a', 0.4 * swOut['ix-sw-2']);

    // The route servers' own ports carry BGP updates: a trickle, and a burst
    // while the leak propagates.
    [
      { link: 'ix-sw-1<->rs1', sw: 'ix-sw-1' },
      { link: 'ix-sw-2<->rs2', sw: 'ix-sw-2' },
    ].forEach((rs, ri) => {
      let updates = 180e3 * (1 + 0.4 * Math.abs(p.noise1D(step / 15 + ri + 40)));
      if (m >= ixLeakFrom && m < ixLeakFrom + 2) {
        updates = 38e6 * (1 + 0.2 * p.noise1D(step / 4 + ri));
      }
      linkUp.set([rs.link], 1);
      set(rs.link, 'a-z', updates * 0.4);
      set(rs.link, 'z-a', updates);
    });

    // PNIs: STREAMCO over two 100G links that share the load, CLOUDNINE
    // over one.
    const streamco = 122e9 * day * noise(1750);
    ['nw-br1<->streamco/1', 'nw-br1<->streamco/2'].forEach((l, i) => {
      const inBps = (streamco / 2) * (1 + 0.02 * p.noise1D(step / 10 + i + 60));
      linkUp.set([l], 1);
      set(l, 'a-z', 0.04 * inBps);
      set(l, 'z-a', inBps);
      brIn['nw-br1'] += inBps;
      brOut['nw-br1'] += 0.04 * inBps;
    });
    const cloud = 46e9 * day * noise(1751);
    linkUp.set(['nw-br2<->cloudnine'], 1);
    set('nw-br2<->cloudnine', 'a-z', 0.2 * cloud);
    set('nw-br2<->cloudnine', 'z-a', cloud);
    brIn['nw-br2'] += cloud;
    brOut['nw-br2'] += 0.2 * cloud;

    // Transit: TRANSIT-A on NW-BR1 takes 55 %, TRANSIT-B on NW-BR2 45 %.
    for (const t of [
      { link: 'nw-br1<->transit-a', br: 'nw-br1', share: 0.55 },
      { link: 'nw-br2<->transit-b', br: 'nw-br2', share: 0.45 },
    ]) {
      const inBps = Math.min(transitIn * t.share, ixTransitMax);
      const out = transitOut * t.share;
      linkUp.set([t.link], 1);
      set(t.link, 'a-z', out);
      set(t.link, 'z-a', inBps);
      brIn[t.br] += inBps;
      brOut[t.br] += out;
    }

    // Northwind's core: everything each border router receives goes to the
    // core, and the core sends it what goes out.
    for (const br of ['nw-br1', 'nw-br2']) {
      const link = 'nw-core<->' + br;
      linkUp.set([link], 1);
      set(link, 'a-z', brOut[br]);
      set(link, 'z-a', brIn[br]);
    }

    // The route-server sessions.
    let received = ixRsPrefixes;
    if (m >= ixLeakFrom && m < ixTripAt) {
      received += (ixLeakRise * (m - ixLeakFrom)) / ixTripAfter;
    }
    ['nw-br1<->rs1', 'nw-br1<->rs2', 'nw-br2<->rs1', 'nw-br2<->rs2'].forEach((s, si) => {
      const wobble = 1 + 0.003 * gm.sin((2 * Math.PI * step) / 150 + si);
      let state = bgpEstablished;
      let up = 1;
      let recv = received * wobble * rsShare;
      let adv = ixAdvertised;
      if (rsDown) {
        // Torn down by max-prefix: idle until the restart timer runs out.
        state = bgpIdle;
        up = 0;
        recv = 0;
        adv = 0;
      }
      bgpUp.set([s], up);
      bgpState.set([s], state);
      bgpPrefixes.set([s, 'received'], gm.round(recv));
      bgpPrefixes.set([s, 'advertised'], adv);
    });
  };
}

module.exports = { register };
