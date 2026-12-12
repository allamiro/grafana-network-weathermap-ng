'use strict';

// Simulated SD-WAN overlay for the SD-WAN demo dashboards (#557): a hub data
// centre and eight branches. The hub has a core switch and two SD-WAN edge
// routers: DC-EDGE-1 terminates the carrier's MPLS L3VPN, DC-EDGE-2 the
// internet (DIA) and the LTE carrier's private APN. Every branch has an MPLS
// circuit, all but BR-PHX a broadband circuit, and BR-SEA and BR-PHX an LTE
// router as a last resort. Each branch builds one IPsec tunnel to the hub over
// each of its circuits, named <branch>/<transport>: br-nyc/mpls, br-nyc/inet,
// br-sea/lte. Internet traffic is backhauled through the hub's firewalls, so
// a branch circuit carries only its tunnel.
//
// Per tunnel and direction ("to-hub" from the branch, "to-branch" from the
// hub) the exporter publishes the traffic in the tunnel and what the edges'
// probes measure on it: one-way latency, loss and jitter, and the strictest
// SLA class the tunnel meets in that direction (2 = voice, 1 = business,
// 0 = default). The tunnel's BFD state is its status (1 = up). The hub's own
// circuits and LAN links carry the sum of the tunnels over them, plus about
// 8 % of IPsec overhead on the circuits.
//
// One hour is one simulated business day (minute m is hour 0.4 m): branches
// are quiet at night, busy from 08:00 to 17:00 with a dip at lunch, and send
// their nightly backups to the hub over MPLS between 01:00 and 03:00. Each
// branch also sees a short burst every 11 minutes, staggered per branch.
//
// Three faults repeat every hour, on fixed minutes of the hour:
//   - minutes 14 to 19: BR-CHI's broadband tunnel goes down (an IPsec rekey
//     failure; the circuit itself stays up). BFD reports it down with 100 %
//     loss, and its traffic moves to the MPLS tunnel;
//   - minutes 24 to 34: a brownout on the carrier's east PE. The MPLS tunnels
//     of BR-NYC, BR-BOS, BR-PHL and BR-ATL lose up to 4.5 % of their packets,
//     gain up to 140 ms of latency and 38 ms of jitter, and fail every SLA
//     class. From minute 25.5 app-aware routing steers voice and business
//     traffic to their broadband tunnels, and moves it back at minute 36.5,
//     after the SLA has held for a while;
//   - minutes 38 to 45: a backhoe cuts the fiber into BR-SEA's building, and
//     its MPLS and broadband circuits, which share the conduit, both go down.
//     The branch runs on LTE alone, which saturates at first.

const gm = require('../lib/gomath');
const { SECOND, MINUTE, HOUR, inWindow, interpDay } = require('./common');

// One branch: its peak download demand (b/s from the hub at the busiest
// hour), its circuits (0 = none: a symmetric MPLS circuit, broadband and LTE
// down and up, all b/s), whether it sits behind the carrier's east PE (the
// brownout), the base one-way latency of each circuit to the hub (ms), and
// whether it sends a nightly backup to the hub. Upload is about 28 % of
// download.
const branch = (b) => ({
  mpls: 0,
  bbDown: 0,
  bbUp: 0,
  lteDown: 0,
  lteUp: 0,
  east: false,
  latMpls: 0,
  latBb: 0,
  backup: false,
  ...b,
});
const sdwanBranches = [
  branch({
    id: 'br-nyc',
    peak: 320e6,
    mpls: 200e6,
    bbDown: 1000e6,
    bbUp: 100e6,
    east: true,
    latMpls: 6,
    latBb: 9,
    backup: true,
  }),
  branch({ id: 'br-bos', peak: 150e6, mpls: 100e6, bbDown: 500e6, bbUp: 50e6, east: true, latMpls: 9, latBb: 13 }),
  branch({ id: 'br-phl', peak: 120e6, mpls: 100e6, bbDown: 300e6, bbUp: 30e6, east: true, latMpls: 5, latBb: 8 }),
  branch({
    id: 'br-atl',
    peak: 160e6,
    mpls: 100e6,
    bbDown: 500e6,
    bbUp: 50e6,
    east: true,
    latMpls: 14,
    latBb: 18,
    backup: true,
  }),
  branch({ id: 'br-chi', peak: 240e6, mpls: 200e6, bbDown: 500e6, bbUp: 50e6, latMpls: 13, latBb: 17 }),
  branch({ id: 'br-dal', peak: 170e6, mpls: 100e6, bbDown: 500e6, bbUp: 50e6, latMpls: 21, latBb: 26, backup: true }),
  branch({
    id: 'br-sea',
    peak: 140e6,
    mpls: 100e6,
    bbDown: 500e6,
    bbUp: 50e6,
    lteDown: 100e6,
    lteUp: 30e6,
    latMpls: 34,
    latBb: 39,
  }),
  branch({ id: 'br-phx', peak: 45e6, mpls: 50e6, lteDown: 100e6, lteUp: 30e6, latMpls: 29 }),
];

// A business day, hour by hour (0 = midnight), as a fraction of the peak.
const sdwanBusinessDay = [
  0.12, 0.1, 0.1, 0.1, 0.1, 0.12, 0.18, 0.35, 0.65, 0.88, 0.97, 1.0, 0.85, 0.92, 1.0, 0.97, 0.9, 0.7, 0.45, 0.3, 0.22,
  0.18, 0.15, 0.13,
];

// The simulated hour of the day: one wall-clock hour is one day.
const sdwanHour = (nowMs) => (24 * (nowMs % HOUR)) / HOUR;

// The fault windows, as minutes of the hour.
const sdwanTunnelDownFrom = 14.0; // br-chi/inet down
const sdwanTunnelDownTo = 19.0;
const sdwanBrownoutFrom = 24.0; // east MPLS brownout
const sdwanBrownoutTo = 34.0;
const sdwanSteerFrom = 25.5; // app-aware steering to broadband
const sdwanSteerTo = 36.5;
const sdwanFiberCutFrom = 38.0; // br-sea on LTE alone
const sdwanFiberCutTo = 45.0;

// The SLA classes: voice needs latency <= 100 ms, loss <= 1 % and jitter
// <= 30 ms; business 200 ms, 3 % and 50 ms.
function sdwanSlaClass(lat, loss, jitter) {
  if (lat <= 100 && loss <= 1 && jitter <= 30) {
    return 2;
  }
  if (lat <= 200 && loss <= 3 && jitter <= 50) {
    return 1;
  }
  return 0;
}

// brownoutShape is 0 outside the brownout, ramps to 1 over its first two
// minutes, holds, and ramps back to 0 over its last two.
function brownoutShape(m) {
  if (m < sdwanBrownoutFrom || m >= sdwanBrownoutTo) {
    return 0;
  }
  return Math.min(1, Math.min((m - sdwanBrownoutFrom) / 2, (sdwanBrownoutTo - m) / 2));
}

// The IPsec overhead on the hub's circuits.
const overhead = 1.08;

const circuits = [
  { link: 'dc-edge-1<->mpls', transport: ['mpls'], factor: overhead },
  { link: 'dc-edge-2<->inet', transport: ['inet'], factor: overhead },
  { link: 'dc-edge-2<->lte', transport: ['lte'], factor: overhead },
  { link: 'dc-core<->dc-edge-1', transport: ['mpls'], factor: 1 },
  { link: 'dc-core<->dc-edge-2', transport: ['inet', 'lte'], factor: 1 },
];

function register(reg) {
  const td = ['tunnel', 'direction'];
  const tunnelBps = reg.gaugeVec(
    'wm_sdwan_tunnel_bps',
    'Simulated SD-WAN tunnel throughput in bits per second (direction to-hub or to-branch).',
    td
  );
  const tunnelLatencyMs = reg.gaugeVec(
    'wm_sdwan_tunnel_latency_ms',
    "Simulated SD-WAN tunnel one-way latency in milliseconds, from the edges' probes (0 while the tunnel is down).",
    td
  );
  const tunnelLossPct = reg.gaugeVec(
    'wm_sdwan_tunnel_loss_pct',
    "Simulated SD-WAN tunnel packet loss in percent, from the edges' probes (100 while the tunnel is down).",
    td
  );
  const tunnelJitterMs = reg.gaugeVec(
    'wm_sdwan_tunnel_jitter_ms',
    "Simulated SD-WAN tunnel jitter in milliseconds, from the edges' probes (0 while the tunnel is down).",
    td
  );
  const tunnelSlaClass = reg.gaugeVec(
    'wm_sdwan_tunnel_sla_class',
    'Simulated strictest SLA class the tunnel meets in this direction (2 = voice, 1 = business, 0 = default only).',
    td
  );
  const tunnelUp = reg.gaugeVec('wm_sdwan_tunnel_up', 'Simulated SD-WAN tunnel BFD state (1 = up, 0 = down).', [
    'tunnel',
  ]);
  const linkBps = reg.gaugeVec(
    'wm_sdwan_link_bps',
    "Simulated throughput of the SD-WAN hub's circuits and LAN links in bits per second (direction to-branch or to-hub).",
    ['link', 'direction']
  );
  const linkUp = reg.gaugeVec(
    'wm_sdwan_link_up',
    "Simulated operational status of the SD-WAN hub's circuits and LAN links (1 = up, 0 = down).",
    ['link']
  );
  const tunnelsUpVec = reg.gaugeVec('wm_sdwan_tunnels_up', 'Simulated number of SD-WAN tunnels up on the device.', [
    'device',
  ]);

  return function simulateSDWAN(p, step, nowMs) {
    const m = (nowMs % HOUR) / 60000;
    const h = sdwanHour(nowMs);
    const day = interpDay(sdwanBusinessDay, h);
    const brown = brownoutShape(m);
    const steer = m >= sdwanSteerFrom && m < sdwanSteerTo;
    const fiberCut = m >= sdwanFiberCutFrom && m < sdwanFiberCutTo;
    const chiInetDown = m >= sdwanTunnelDownFrom && m < sdwanTunnelDownTo;

    const hub = { mpls: { down: 0, up: 0 }, inet: { down: 0, up: 0 }, lte: { down: 0, up: 0 } };
    const edgeTunnels = { 'dc-edge-1': 0, 'dc-edge-2': 0 };

    sdwanBranches.forEach((b, bi) => {
      const seed = bi * 7 + 900;
      let demand = b.peak * day * (1 + 0.12 * p.noise2D(step / 70, seed));
      // A short burst every 11 minutes, staggered per branch.
      if (inWindow(nowMs - bi * 83 * SECOND, 11 * MINUTE, 40 * SECOND)) {
        demand *= 1.45;
      }
      const upRatio = 0.28 * (1 + 0.15 * p.noise2D(step / 90, seed + 3));

      // Which tunnels can carry traffic right now.
      const mplsUp = b.mpls > 0 && !(b.id === 'br-sea' && fiberCut);
      const inetUp = b.bbDown > 0 && !(b.id === 'br-sea' && fiberCut) && !(b.id === 'br-chi' && chiInetDown);
      const lteUp = b.lteDown > 0;

      // The share of the branch's traffic on each tunnel. Voice, video and
      // ERP (45 %) prefer MPLS, the rest goes over broadband; a branch
      // without broadband sends everything over MPLS. LTE only carries
      // traffic when nothing else is up.
      let mplsShare = 0;
      let inetShare = 0;
      let lteShare = 0;
      if (mplsUp && inetUp) {
        mplsShare = 0.45;
        if (b.east && steer) {
          mplsShare = 0.08; // only default-class traffic is left on MPLS
        }
        inetShare = 1 - mplsShare;
      } else if (mplsUp) {
        mplsShare = 1;
      } else if (inetUp) {
        inetShare = 1;
      } else if (lteUp) {
        lteShare = 1;
      }

      let backupUp = 0;
      if (b.backup && h >= 1 && h < 3 && mplsUp) {
        // Nightly backup to the hub, over MPLS, ramping in and out.
        backupUp = 0.55 * b.mpls * Math.min(1, Math.min((h - 1) / 0.3, (3 - h) / 0.3));
      }

      const tunnels = [
        {
          transport: 'mpls',
          up: mplsUp,
          share: mplsShare,
          capDown: b.mpls,
          capUp: b.mpls,
          lat: b.latMpls,
          jit: 1.5,
          loss: 0.02,
          extraUp: backupUp,
        },
        {
          transport: 'inet',
          up: inetUp,
          share: inetShare,
          capDown: b.bbDown,
          capUp: b.bbUp,
          lat: b.latBb,
          jit: 4,
          loss: 0.08,
          extraUp: 0,
        },
        {
          transport: 'lte',
          up: lteUp,
          share: lteShare,
          capDown: b.lteDown,
          capUp: b.lteUp,
          lat: 48,
          jit: 11,
          loss: 0.3,
          extraUp: 0,
        },
      ];
      let tunnelsUp = 0;
      tunnels.forEach((t, ti) => {
        if (t.capDown === 0) {
          return;
        }
        const name = b.id + '/' + t.transport;
        const tseed = seed + ti * 31;
        if (!t.up) {
          // BFD down: the tunnel carries nothing and its probes are lost.
          tunnelUp.set([name], 0);
          for (const dir of ['to-hub', 'to-branch']) {
            tunnelBps.set([name, dir], 0);
            tunnelLatencyMs.set([name, dir], 0);
            tunnelJitterMs.set([name, dir], 0);
            tunnelLossPct.set([name, dir], 100);
            tunnelSlaClass.set([name, dir], 0);
          }
          return;
        }
        tunnelsUp++;
        if (t.transport === 'mpls') {
          edgeTunnels['dc-edge-1']++;
        } else {
          edgeTunnels['dc-edge-2']++;
        }
        tunnelUp.set([name], 1);

        let down = demand * t.share;
        let upBps = demand * upRatio * t.share + t.extraUp;
        if (t.share === 0) {
          // An idle tunnel still carries BFD probes and control traffic.
          down = 45e3 * (1 + 0.2 * p.noise1D(step / 20 + tseed));
          upBps = 40e3 * (1 + 0.2 * p.noise1D(step / 20 + tseed + 1));
        }
        // A circuit carries at most about 97 % of its rate.
        down = Math.min(down, 0.97 * t.capDown * (1 + 0.01 * p.noise1D(step / 5 + tseed)));
        upBps = Math.min(upBps, 0.97 * t.capUp * (1 + 0.01 * p.noise1D(step / 5 + tseed + 2)));
        tunnelBps.set([name, 'to-branch'], down);
        tunnelBps.set([name, 'to-hub'], upBps);
        hub[t.transport].down += down;
        hub[t.transport].up += upBps;

        ['to-hub', 'to-branch'].forEach((dir, di) => {
          const util = dir === 'to-branch' ? down / t.capDown : upBps / t.capUp;
          const dseed = tseed + di * 13;
          // Queues build up as a circuit fills: latency, jitter and,
          // past 95 %, loss.
          const queue = gm.pow(Math.max(0, util - 0.8) / 0.2, 2);
          let lat = t.lat * (1 + 0.08 * p.noise2D(step / 40, dseed)) + 60 * queue;
          let jit = t.jit * (1 + 0.3 * Math.abs(p.noise2D(step / 25, dseed + 5))) + 30 * queue;
          let loss = t.loss * (1 + Math.abs(p.noise2D(step / 30, dseed + 7)));
          if (util > 0.95) {
            loss += (1.2 * (util - 0.95)) / 0.05;
          }
          if (t.transport === 'mpls' && b.east) {
            lat += 140 * brown;
            jit += 38 * brown;
            loss += 4.5 * brown * (1 + 0.15 * p.noise1D(step / 8 + dseed));
          }
          tunnelLatencyMs.set([name, dir], lat);
          tunnelJitterMs.set([name, dir], jit);
          tunnelLossPct.set([name, dir], loss);
          tunnelSlaClass.set([name, dir], sdwanSlaClass(lat, loss, jit));
        });
      });
      tunnelsUpVec.set([b.id], tunnelsUp);
    });

    // The hub: each edge's circuit carries its tunnels plus IPsec overhead,
    // and the LAN links from the core switch carry the same traffic without it.
    for (const c of circuits) {
      let down = 0;
      let up = 0;
      for (const t of c.transport) {
        down += hub[t].down;
        up += hub[t].up;
      }
      linkUp.set([c.link], 1);
      linkBps.set([c.link, 'to-branch'], down * c.factor);
      linkBps.set([c.link, 'to-hub'], up * c.factor);
    }
    for (const [dev, n] of Object.entries(edgeTunnels)) {
      tunnelsUpVec.set([dev], n);
    }
  };
}

module.exports = { register };
