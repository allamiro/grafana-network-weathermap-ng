'use strict';

// Simulated data-centre leaf-spine fabric for the leaf-spine demo dashboards
// (#557). Four spines and eight leaves: six server leaves in three MLAG pairs
// and a pair of border leaves. Every leaf has one routed 400G uplink to every
// spine and runs eBGP over each, so it spreads its traffic over four
// equal-cost paths (ECMP). The border leaves reach the internet over two 100G
// transit links and hairpin inspected traffic through a firewall each, over a
// 4 x 100G LACP bundle (Po10). Each MLAG pair has a 2 x 100G peer link.
//
// Links are named A<->Z. On the fabric A is the leaf, so direction "tx" is
// upstream (leaf to spine) and "rx" downstream; elsewhere A is the border leaf
// or the lower-numbered peer. "tx" is what A transmits and "rx" what A
// receives, as the out and in counters of A's interface read.
//
// Traffic: each leaf's upstream and downstream totals follow the compressed
// day (diurnal, in wan.js) with Perlin noise and a 40-second microburst every
// 11 minutes, staggered per leaf. ECMP splits a leaf's total over the spines it
// has a live uplink to, with a few percent of hash imbalance per link. A LACP
// bundle splits its traffic over its live members the same way.
//
// Four faults repeat every hour, on fixed minutes of the hour:
//   - 05-13: a member of BORDER-2<->FW-2's Po10 (Ethernet1/43) goes down. The
//     bundle stays up on three members, 300G instead of 400G; the same traffic
//     spreads over them, so the bundle's utilisation rises by a third;
//   - 17-23: SPINE-3 reloads. Its eight uplinks go down, and every leaf's ECMP
//     spreads its traffic over the other three spines, a third more on each;
//   - 28-36: LEAF-4's uplink to SPINE-2 flaps (a failing optic): down for 45 s
//     of every 2 minutes, with CRC errors while it is up. Each time it drops,
//     LEAF-4 moves its SPINE-2 share to the other three spines;
//   - 42-54: a backup job from the storage leaves (LEAF-3) to an offsite
//     target congests BORDER-1's 100G transit link: TCP fills it, egress sits
//     at 95-98.5% and output discards climb.

const gm = require('../lib/gomath');
const { SECOND, MINUTE, HOUR, diurnal, inWindow } = require('./common');

const lsUplinkSpeed = 400e9;
const lsMemberSpeed = 100e9;

const lsSpines = ['SPINE-1', 'SPINE-2', 'SPINE-3', 'SPINE-4'];

// A leaf: its uplink utilisation per 400G uplink with all four spines up
// (upstream and downstream), the spine-facing port it lands on
// (Ethernet1/<port> on every spine), and its offset in the burst cycle, in
// steps of 83 seconds, so the leaves' microbursts don't line up.
const leaf = (name, up, down, spinePort, burstPhase) => ({ name, up, down, spinePort, burstPhase });
const lsLeaves = [
  leaf('LEAF-1', 0.24, 0.3, 1, 0),
  leaf('LEAF-2', 0.22, 0.28, 2, 1),
  // The storage pair: replication and backups, heavier upstream.
  leaf('LEAF-3', 0.34, 0.26, 3, 2),
  leaf('LEAF-4', 0.31, 0.25, 4, 3),
  leaf('LEAF-5', 0.18, 0.21, 5, 4),
  leaf('LEAF-6', 0.2, 0.19, 6, 5),
  // The border pair: north-south traffic, heavier downstream (servers to the
  // internet and the firewalls).
  leaf('BORDER-1', 0.15, 0.21, 7, 6),
  leaf('BORDER-2', 0.14, 0.19, 8, 7),
];

// The rest of the fabric: MLAG peer links, the firewall bundles and the
// transit links. tx and rx are the utilisation in each direction; members
// are the LACP members on A, for a bundle with per-member counters.
const edge = (a, aIf, z, zIf, capacity, tx, rx, members = null) => ({ a, aIf, z, zIf, capacity, tx, rx, members });
const po10 = ['Ethernet1/41', 'Ethernet1/42', 'Ethernet1/43', 'Ethernet1/44'];
const lsEdges = [
  edge('LEAF-1', 'Port-Channel1', 'LEAF-2', 'Port-Channel1', 2 * lsMemberSpeed, 0.05, 0.04),
  edge('LEAF-3', 'Port-Channel1', 'LEAF-4', 'Port-Channel1', 2 * lsMemberSpeed, 0.07, 0.06),
  edge('LEAF-5', 'Port-Channel1', 'LEAF-6', 'Port-Channel1', 2 * lsMemberSpeed, 0.03, 0.04),
  edge('BORDER-1', 'Port-Channel1', 'BORDER-2', 'Port-Channel1', 2 * lsMemberSpeed, 0.06, 0.05),
  edge('BORDER-1', 'Port-Channel10', 'FW-1', 'ae1', 4 * lsMemberSpeed, 0.42, 0.4, po10),
  edge('BORDER-2', 'Port-Channel10', 'FW-2', 'ae1', 4 * lsMemberSpeed, 0.5, 0.48, po10),
  edge('BORDER-1', 'Ethernet1/45', 'INTERNET', 'ISP-A', 100e9, 0.48, 0.36),
  edge('BORDER-2', 'Ethernet1/45', 'INTERNET', 'ISP-B', 100e9, 0.4, 0.33),
];

const lsID = (device) => device.toLowerCase();

// lsEdgeLoad is the traffic an edge link is offered in each direction, before
// any fault: its base utilisation through the day, with Perlin noise. The
// firewall bundles carry mostly east-west inspection between tenants, which
// follows the day much less than the transit links do.
function lsEdgeLoad(p, e, ei, t, day) {
  const seed = ei * 10 + 1000;
  if (e.members !== null) {
    day = 1 + 0.3 * (day - 1);
  }
  const tx = e.tx * e.capacity * day * (1 + 0.2 * p.noise2D(t / 70, seed));
  const rx = e.rx * e.capacity * day * (1 + 0.2 * p.noise2D(t / 70, seed + 1));
  return [tx, rx];
}

const lsPeriod = HOUR;

// The LACP member down: minutes 5 to 13.
const lsLagLink = 'border-2<->fw-2';
const lsLagMember = 'Ethernet1/43';
const lsLagStart = 5 * MINUTE;
const lsLagEnd = 13 * MINUTE;

// The spine reload: minutes 17 to 23.
const lsSpineDown = 'SPINE-3';
const lsSpineStart = 17 * MINUTE;
const lsSpineEnd = 23 * MINUTE;

// The flapping uplink: minutes 28 to 36, down for the first 45 s of every 2 minutes.
const lsFlapLeaf = 'LEAF-4';
const lsFlapSpine = 'SPINE-2';
const lsFlapStart = 28 * MINUTE;
const lsFlapEnd = 36 * MINUTE;
const lsFlapCycle = 2 * MINUTE;
const lsFlapDown = 45 * SECOND;

// The congested transit link: minutes 42 to 54.
const lsCongestLink = 'border-1<->internet';
const lsCongestStart = 42 * MINUTE;
const lsCongestEnd = 54 * MINUTE;

// How much a link can carry before it drops: the rest is discarded. Go folds
// constant expressions exactly, so its lsMaxUtil*lsUplinkSpeed and
// lsMaxUtil-0.93 are these, not the float64 products.
const lsMaxUtil = 0.985;
const lsMaxUplink = 394e9; // lsMaxUtil * lsUplinkSpeed
const lsDiscardSpan = 0.055; // lsMaxUtil - 0.93

function register(reg) {
  const linkBps = reg.gaugeVec(
    'wm_ls_link_bps',
    'Simulated leaf-spine link throughput in bits per second; direction tx = A to Z, rx = Z to A (a LACP bundle: the sum of its members).',
    ['link', 'device', 'peer', 'interface', 'direction']
  );
  const linkStatus = reg.gaugeVec(
    'wm_ls_link_status',
    'Simulated leaf-spine link operational status (1 = up, 0 = down; a LACP bundle is up while any member is).',
    ['link']
  );
  const linkErrors = reg.gaugeVec(
    'wm_ls_link_errors',
    'Simulated leaf-spine input (CRC) errors per second, both ends of the link together.',
    ['link']
  );
  const linkDiscards = reg.gaugeVec(
    'wm_ls_link_discards',
    "Simulated output discards per second on the border leaves' transit links; direction tx = at A (egress), rx = at Z.",
    ['link', 'direction']
  );
  const lagCapacityBps = reg.gaugeVec(
    'wm_ls_lag_capacity_bps',
    'Simulated LACP bundle capacity: live members times the member speed, in bits per second.',
    ['link']
  );
  const lagMembersUp = reg.gaugeVec(
    'wm_ls_lag_members_up',
    'Simulated number of LACP bundle members up (collecting and distributing).',
    ['link']
  );
  const lagStatus = reg.gaugeVec(
    'wm_ls_lag_status',
    "Simulated LACP bundle status as the share of its members up (1 = all up, 0.75 = 3 of 4, 0 = down), for the demo's degraded link status (#557).",
    ['link']
  );
  const lagMemberBps = reg.gaugeVec(
    'wm_ls_lag_member_bps',
    "Simulated LACP member throughput in bits per second; member = A's interface, direction tx = A to Z, rx = Z to A.",
    ['link', 'member', 'direction']
  );
  const deviceStatus = reg.gaugeVec('wm_ls_device_status', 'Simulated leaf-spine device status (1 = up, 0 = down).', [
    'device',
  ]);
  const bgpPeersUp = reg.gaugeVec(
    'wm_ls_bgp_peers_up',
    'Simulated established fabric eBGP sessions per switch (on a leaf: its ECMP uplinks).',
    ['device']
  );

  return function simulateLeafSpine(p, step, nowMs) {
    const phase = nowMs % lsPeriod;
    const inRange = (start, end) => phase >= start && phase < end;
    const day = diurnal(gm, nowMs);
    const t = step;

    const spineUp = new Map();
    for (const s of lsSpines) {
      spineUp.set(s, !(s === lsSpineDown && inRange(lsSpineStart, lsSpineEnd)));
    }
    const flapDown = inRange(lsFlapStart, lsFlapEnd) && (phase - lsFlapStart) % lsFlapCycle < lsFlapDown;

    // The backup job offers up to 80G from LEAF-3 through the fabric to
    // BORDER-1 and out of its transit link, ramping up over 2 minutes. TCP
    // fills whatever the transit link has left, and the fabric carries only
    // what the transit link does.
    let offered = 0;
    if (inRange(lsCongestStart, lsCongestEnd)) {
      offered = 80e9 * Math.min(1, (phase - lsCongestStart) / (2 * MINUTE));
    }
    let backup = 0;
    lsEdges.forEach((e, ei) => {
      if (lsID(e.a) + '<->' + lsID(e.z) === lsCongestLink) {
        const [tx] = lsEdgeLoad(p, e, ei, t, day);
        backup = Math.max(0, Math.min(offered, lsMaxUtil * e.capacity - tx));
      }
    });

    const peersUp = new Map();
    const addPeer = (d) => peersUp.set(d, (peersUp.get(d) ?? 0) + 1);
    lsLeaves.forEach((lf, li) => {
      const seed = li * 10 + 900;
      // A microburst: 40 s every 11 minutes, staggered per leaf.
      let burst = 1;
      if (inWindow(nowMs - lf.burstPhase * 83 * SECOND, 11 * MINUTE, 40 * SECOND)) {
        burst = 1.5;
      }
      let upTotal = lf.up * 4 * lsUplinkSpeed * day * burst * (1 + 0.35 * p.noise2D(t / 80, seed));
      let downTotal = lf.down * 4 * lsUplinkSpeed * day * burst * (1 + 0.35 * p.noise2D(t / 80, seed + 1));
      if (lf.name === 'LEAF-3') {
        upTotal += backup;
      } else if (lf.name === 'BORDER-1') {
        downTotal += backup;
      }

      // The live uplinks and their ECMP hash weights.
      let sumUp = 0;
      let sumDown = 0;
      const ups = lsSpines.map((s, si) => {
        const u = {
          spine: s,
          up: spineUp.get(s),
          wUp: 0,
          wDown: 0,
          link: lsID(lf.name) + '<->' + lsID(s),
          leafIf: 'Ethernet1/' + (49 + si),
        };
        if (lf.name === lsFlapLeaf && s === lsFlapSpine && flapDown) {
          u.up = false;
        }
        if (u.up) {
          u.wUp = 1 + 0.06 * p.noise2D(t / 25, seed + si + 2);
          u.wDown = 1 + 0.06 * p.noise2D(t / 25, seed + si + 6);
          sumUp += u.wUp;
          sumDown += u.wDown;
          addPeer(lf.name);
          addPeer(s);
        }
        return u;
      });

      for (const u of ups) {
        let tx = 0;
        let rx = 0;
        let status = 0;
        if (u.up) {
          status = 1;
          tx = Math.min((upTotal * u.wUp) / sumUp, lsMaxUplink);
          rx = Math.min((downTotal * u.wDown) / sumDown, lsMaxUplink);
        }
        let errs = 0;
        if (lf.name === lsFlapLeaf && u.spine === lsFlapSpine && inRange(lsFlapStart, lsFlapEnd) && u.up) {
          // The failing optic corrupts frames while the link is up.
          errs = 120 + 260 * Math.abs(p.noise2D(t / 6, seed + 20));
        }
        linkStatus.set([u.link], status);
        linkBps.set([u.link, lf.name, u.spine, u.leafIf, 'tx'], tx);
        linkBps.set([u.link, lf.name, u.spine, u.leafIf, 'rx'], rx);
        linkErrors.set([u.link], errs);
      }
    });

    lsEdges.forEach((e, ei) => {
      const seed = ei * 10 + 1000;
      const link = lsID(e.a) + '<->' + lsID(e.z);
      let [tx, rx] = lsEdgeLoad(p, e, ei, t, day);
      if (link === lsCongestLink && backup > 0) {
        // TCP saws between about 95.5 and 98.5% of the line rate.
        tx = Math.min(tx + backup, (lsMaxUtil - 0.03 * Math.abs(p.noise2D(t / 4, seed + 5))) * e.capacity);
      }
      tx = Math.min(tx, lsMaxUtil * e.capacity);
      rx = Math.min(rx, lsMaxUtil * e.capacity);
      if (link.endsWith('<->internet')) {
        // Output discards: the egress queue starts dropping in bursts above
        // about 93% and drops up to ~150k packets a second at line rate.
        const discards = (bps, s) => {
          const over = (bps / e.capacity - 0.93) / lsDiscardSpan;
          return Math.max(0, over) * 150e3 * (1 + 0.3 * p.noise2D(t / 5, s));
        };
        linkDiscards.set([link, 'tx'], discards(tx, seed + 3));
        linkDiscards.set([link, 'rx'], discards(rx, seed + 4));
      }

      if (e.members !== null) {
        // LACP hashes each flow onto one live member, with a few percent of
        // imbalance; a member that is down carries nothing.
        let live = 0;
        const wTx = e.members.map(() => 0);
        const wRx = e.members.map(() => 0);
        let sumTx = 0;
        let sumRx = 0;
        e.members.forEach((m, mi) => {
          if (link === lsLagLink && m === lsLagMember && inRange(lsLagStart, lsLagEnd)) {
            return;
          }
          live++;
          wTx[mi] = 1 + 0.08 * p.noise2D(t / 30, seed + mi + 2);
          wRx[mi] = 1 + 0.08 * p.noise2D(t / 30, seed + mi + 7);
          sumTx += wTx[mi];
          sumRx += wRx[mi];
        });
        const capacity = live * lsMemberSpeed;
        tx = Math.min(tx, lsMaxUtil * capacity);
        rx = Math.min(rx, lsMaxUtil * capacity);
        e.members.forEach((m, mi) => {
          let mTx = 0;
          let mRx = 0;
          if (wTx[mi] > 0) {
            mTx = (tx * wTx[mi]) / sumTx;
            mRx = (rx * wRx[mi]) / sumRx;
          }
          lagMemberBps.set([link, m, 'tx'], mTx);
          lagMemberBps.set([link, m, 'rx'], mRx);
        });
        lagCapacityBps.set([link], capacity);
        lagMembersUp.set([link], live);
        lagStatus.set([link], live / e.members.length);
      }

      linkStatus.set([link], 1);
      linkBps.set([link, e.a, e.z, e.aIf, 'tx'], tx);
      linkBps.set([link, e.a, e.z, e.aIf, 'rx'], rx);
      linkErrors.set([link], 0);
    });

    const devices = [...lsSpines, 'FW-1', 'FW-2', ...lsLeaves.map((l) => l.name)];
    for (const d of devices) {
      let status = 1;
      if (d.startsWith('SPINE-') && !spineUp.get(d)) {
        status = 0;
      }
      deviceStatus.set([d], status);
      if (!d.startsWith('FW-')) {
        bgpPeersUp.set([d], peersUp.get(d) ?? 0);
      }
    }
  };
}

module.exports = { register };
