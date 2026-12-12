'use strict';

// Simulated MPLS core for the MPLS demo dashboards (#557): a service
// provider's backbone of four P routers (P-NYC, P-CHI, P-ATL, P-DAL) on 100G
// links, four PE routers, and six customer sites (CE routers) of three L3VPN
// customers. P-ATL and P-DAL are joined by two parallel 100G links, which
// share their traffic equally (ECMP). Every link is named A<->Z; direction
// "a-z" is the traffic A sends to Z, "z-a" what Z sends back.
//
// Traffic is a set of one-way flows, each with a primary and a backup path:
//   - each customer VPN has an RSVP-TE LSP per direction between its two PEs,
//     with a primary path and a disjoint, hot-standby backup path: ACME
//     (PE-NYC <-> PE-DAL), GLOBEX (PE-NYC <-> PE-CHI) and INITECH (PE-MIA <->
//     PE-DAL). Their traffic follows a business day;
//   - the rest of the network's traffic between the P routers (internet,
//     other PEs' customers) is LDP over the IGP's shortest path, and follows
//     a residential day, busiest in the evening.
//
// One hour is one simulated day (minute m is hour 0.4 m). Three faults
// repeat every hour, on fixed minutes of the hour:
//   - minutes 30 to 37: the P-NYC <-> P-CHI fiber is cut. For the first
//     minute RSVP-TE fast reroute sends the LSPs over the facility bypass
//     around the cut (P-NYC, P-ATL, P-DAL, P-CHI); then each head-end PE
//     switches to its backup LSP, so the traffic leaves the primary path at
//     the PE (PE-NYC's uplink to P-NYC empties, its uplink to P-ATL fills).
//     The IGP moves the LDP traffic onto the same detour;
//   - minutes 42 to 46: PE-MIA reloads after a line-card crash. It, its
//     uplink and INITECH-MIA's access link go down, and INITECH's LSPs with
//     them;
//   - minutes 49 to 57: a live sports stream from the CDN cache behind P-CHI
//     peaks with the evening, and P-CHI -> P-DAL runs out of capacity: it
//     carries 97 to 99 % and drops packets.

const { SECOND, MINUTE, HOUR, inWindow, interpDay } = require('./common');

// The links, A first, and their capacity.
const mplsLinks = [
  // Core.
  ['p-nyc<->p-chi', 100e9],
  ['p-nyc<->p-atl', 100e9],
  ['p-chi<->p-dal', 100e9],
  ['p-atl<->p-dal/1', 100e9],
  ['p-atl<->p-dal/2', 100e9],
  // PE uplinks: PE-NYC and PE-DAL are dual-homed.
  ['pe-nyc<->p-nyc', 100e9],
  ['pe-nyc<->p-atl', 100e9],
  ['pe-chi<->p-chi', 100e9],
  ['pe-dal<->p-chi', 100e9],
  ['pe-dal<->p-dal', 100e9],
  ['pe-mia<->p-atl', 100e9],
  // Customer access.
  ['acme-hq<->pe-nyc', 100e9],
  ['globex-ny<->pe-nyc', 40e9],
  ['globex-chi<->pe-chi', 40e9],
  ['acme-dc<->pe-dal', 100e9],
  ['initech-dal<->pe-dal', 40e9],
  ['initech-mia<->pe-mia', 40e9],
].map(([name, capacity]) => ({ name, capacity }));

const mplsDevices = [
  'P-NYC',
  'P-CHI',
  'P-ATL',
  'P-DAL',
  'PE-NYC',
  'PE-CHI',
  'PE-DAL',
  'PE-MIA',
  'ACME-HQ',
  'ACME-DC',
  'GLOBEX-NY',
  'GLOBEX-CHI',
  'INITECH-MIA',
  'INITECH-DAL',
];

// One flow: a node path for its primary and its backup, its peak rate, and
// whether it follows the business or the residential day. An RSVP flow is an
// LSP named after its VPN and direction ("" for LDP, which follows the IGP);
// bypass is the primary path with the fast-reroute detour, during the first
// minute of the cut. "p-atl ~ p-dal" in a path means the two parallel links,
// shared equally.
const flow = (f) => ({ lsp: '', bypass: null, business: false, ...f });
const mplsFlows = [
  // ACME: HQ in New York, data centre in Dallas (replication, business day).
  flow({
    lsp: 'acme:nyc->dal',
    peak: 22e9,
    business: true,
    primary: ['acme-hq', 'pe-nyc', 'p-nyc', 'p-chi', 'pe-dal', 'acme-dc'],
    bypass: ['acme-hq', 'pe-nyc', 'p-nyc', 'p-atl', 'p-dal', 'p-chi', 'pe-dal', 'acme-dc'],
    backup: ['acme-hq', 'pe-nyc', 'p-atl', 'p-dal', 'pe-dal', 'acme-dc'],
  }),
  flow({
    lsp: 'acme:dal->nyc',
    peak: 11e9,
    business: true,
    primary: ['acme-dc', 'pe-dal', 'p-chi', 'p-nyc', 'pe-nyc', 'acme-hq'],
    bypass: ['acme-dc', 'pe-dal', 'p-chi', 'p-dal', 'p-atl', 'p-nyc', 'pe-nyc', 'acme-hq'],
    backup: ['acme-dc', 'pe-dal', 'p-dal', 'p-atl', 'pe-nyc', 'acme-hq'],
  }),
  // GLOBEX: New York and Chicago offices.
  flow({
    lsp: 'globex:ny->chi',
    peak: 14e9,
    business: true,
    primary: ['globex-ny', 'pe-nyc', 'p-nyc', 'p-chi', 'pe-chi', 'globex-chi'],
    bypass: ['globex-ny', 'pe-nyc', 'p-nyc', 'p-atl', 'p-dal', 'p-chi', 'pe-chi', 'globex-chi'],
    backup: ['globex-ny', 'pe-nyc', 'p-atl', 'p-dal', 'p-chi', 'pe-chi', 'globex-chi'],
  }),
  flow({
    lsp: 'globex:chi->ny',
    peak: 12e9,
    business: true,
    primary: ['globex-chi', 'pe-chi', 'p-chi', 'p-nyc', 'pe-nyc', 'globex-ny'],
    bypass: ['globex-chi', 'pe-chi', 'p-chi', 'p-dal', 'p-atl', 'p-nyc', 'pe-nyc', 'globex-ny'],
    backup: ['globex-chi', 'pe-chi', 'p-chi', 'p-dal', 'p-atl', 'pe-nyc', 'globex-ny'],
  }),
  // INITECH: Miami plant and Dallas office. Its primary avoids the cut.
  flow({
    lsp: 'initech:mia->dal',
    peak: 9e9,
    business: true,
    primary: ['initech-mia', 'pe-mia', 'p-atl', 'p-dal', 'pe-dal', 'initech-dal'],
    backup: ['initech-mia', 'pe-mia', 'p-atl', 'p-nyc', 'p-chi', 'pe-dal', 'initech-dal'],
  }),
  flow({
    lsp: 'initech:dal->mia',
    peak: 12e9,
    business: true,
    primary: ['initech-dal', 'pe-dal', 'p-dal', 'p-atl', 'pe-mia', 'initech-mia'],
    backup: ['initech-dal', 'pe-dal', 'p-chi', 'p-nyc', 'p-atl', 'pe-mia', 'initech-mia'],
  }),
  // The rest of the network: LDP between the P routers, residential day.
  flow({ peak: 31e9, primary: ['p-nyc', 'p-chi'], backup: ['p-nyc', 'p-atl', 'p-dal', 'p-chi'] }),
  flow({ peak: 27e9, primary: ['p-chi', 'p-nyc'], backup: ['p-chi', 'p-dal', 'p-atl', 'p-nyc'] }),
  flow({ peak: 21e9, primary: ['p-nyc', 'p-atl'], backup: ['p-nyc', 'p-atl'] }),
  flow({ peak: 18e9, primary: ['p-atl', 'p-nyc'], backup: ['p-atl', 'p-nyc'] }),
  flow({ peak: 38e9, primary: ['p-chi', 'p-dal'], backup: ['p-chi', 'p-dal'] }),
  flow({ peak: 33e9, primary: ['p-dal', 'p-chi'], backup: ['p-dal', 'p-chi'] }),
  flow({ peak: 74e9, primary: ['p-atl', 'p-dal'], backup: ['p-atl', 'p-dal'] }),
  flow({ peak: 70e9, primary: ['p-dal', 'p-atl'], backup: ['p-dal', 'p-atl'] }),
  flow({ peak: 14e9, primary: ['p-nyc', 'p-chi', 'p-dal'], backup: ['p-nyc', 'p-atl', 'p-dal'] }),
  flow({ peak: 12e9, primary: ['p-dal', 'p-chi', 'p-nyc'], backup: ['p-dal', 'p-atl', 'p-nyc'] }),
];

// A business day and a residential day, hour by hour (0 = midnight), as a
// fraction of the peak.
const mplsBusinessDay = [
  0.12, 0.1, 0.1, 0.1, 0.1, 0.12, 0.18, 0.35, 0.65, 0.88, 0.97, 1.0, 0.85, 0.92, 1.0, 0.97, 0.9, 0.7, 0.45, 0.3, 0.22,
  0.18, 0.15, 0.13,
];

const mplsResidentialDay = [
  0.8, 0.62, 0.47, 0.37, 0.32, 0.3, 0.33, 0.4, 0.48, 0.55, 0.6, 0.63, 0.66, 0.67, 0.68, 0.7, 0.73, 0.77, 0.82, 0.89,
  0.96, 1.0, 0.97, 0.9,
];

// The fault windows, as minutes of the hour.
const mplsCutFrom = 30.0;
const mplsCutTo = 37.0;
const mplsFrrEnd = 31.0; // mplsCutFrom + 1 minute on the bypass before the head-end switches
const mplsPeDownFrom = 42.0;
const mplsPeDown = 46.0;
const mplsSurgeFrom = 49.0;
const mplsSurgeTo = 57.0;

const mplsCutLink = 'p-nyc<->p-chi';
const mplsDownPe = 'pe-mia';

// mplsPathUses reports whether a node path crosses the link a<->z, either way.
function mplsPathUses(path, link) {
  const [a, z] = link.split('<->');
  for (let i = 0; i + 1 < path.length; i++) {
    if ((path[i] === a && path[i + 1] === z) || (path[i] === z && path[i + 1] === a)) {
      return true;
    }
  }
  return false;
}

function register(reg) {
  const linkBps = reg.gaugeVec(
    'wm_mpls_link_bps',
    'Simulated MPLS core link throughput in bits per second (direction a-z or z-a).',
    ['link', 'direction']
  );
  const linkUp = reg.gaugeVec('wm_mpls_link_up', 'Simulated MPLS link operational status (1 = up, 0 = down).', [
    'link',
  ]);
  const linkDiscardsPps = reg.gaugeVec(
    'wm_mpls_link_discards_pps',
    'Simulated output discards on the sending end of a core or PE link, in packets per second.',
    ['link', 'direction']
  );
  const linkLsps = reg.gaugeVec(
    'wm_mpls_link_lsps',
    'Simulated number of RSVP-TE LSPs carrying traffic over a core or PE link in this direction (fast-reroute bypasses included).',
    ['link', 'direction']
  );
  const lspBps = reg.gaugeVec(
    'wm_mpls_lsp_bps',
    'Simulated traffic carried by an RSVP-TE LSP (path primary or backup), in bits per second.',
    ['lsp', 'path']
  );
  const deviceUp = reg.gaugeVec('wm_mpls_device_up', 'Simulated MPLS router status (1 = up, 0 = down).', ['device']);

  return function simulateMPLS(p, step, nowMs) {
    const m = (nowMs % HOUR) / 60000;
    const h = (24 * m) / 60;
    const business = interpDay(mplsBusinessDay, h);
    const residential = interpDay(mplsResidentialDay, h);
    const cut = m >= mplsCutFrom && m < mplsCutTo;
    const frr = cut && m < mplsFrrEnd;
    const peDown = m >= mplsPeDownFrom && m < mplsPeDown;

    // Per link name and direction: bits per second and LSPs.
    const load = new Map();
    const lsps = new Map();
    for (const l of mplsLinks) {
      load.set(l.name, { 'a-z': 0, 'z-a': 0 });
      lsps.set(l.name, { 'a-z': 0, 'z-a': 0 });
    }
    // addHop puts rate on the link between two adjacent nodes, in the
    // direction from -> to, splitting over parallel links.
    const addHop = (from, to, rate, lsp) => {
      for (const suffix of ['', '/1', '/2']) {
        for (const [name, d] of [
          [from + '<->' + to + suffix, 'a-z'],
          [to + '<->' + from + suffix, 'z-a'],
        ]) {
          if (load.has(name)) {
            const share = suffix !== '' ? 0.5 : 1;
            load.get(name)[d] += rate * share;
            if (lsp) {
              lsps.get(name)[d]++;
            }
          }
        }
      }
    };

    mplsFlows.forEach((f, fi) => {
      const day = f.business ? business : residential;
      let rate = f.peak * day * (1 + 0.1 * p.noise2D(step / 60, fi + 1300));
      // A short burst every 13 minutes, staggered per flow.
      if (inWindow(nowMs - fi * 71 * SECOND, 13 * MINUTE, 45 * SECOND)) {
        rate *= 1.3;
      }
      let path = f.primary;
      let onBackup = false;
      if (cut && mplsPathUses(f.primary, mplsCutLink)) {
        if (frr && f.bypass !== null) {
          path = f.bypass;
        } else {
          path = f.backup;
          onBackup = true;
        }
      }
      if (peDown && path.includes(mplsDownPe)) {
        // The head end or tail end is gone: nothing gets through.
        rate = 0;
      }
      if (f.lsp !== '') {
        lspBps.set([f.lsp, 'primary'], onBackup ? 0 : rate);
        lspBps.set([f.lsp, 'backup'], onBackup ? rate : 0);
      }
      if (rate === 0) {
        return;
      }
      for (let i = 0; i + 1 < path.length; i++) {
        // Only the core hops count LSPs; the CE access links carry
        // plain IP.
        addHop(path[i], path[i + 1], rate, f.lsp !== '' && i > 0 && i + 2 < path.length);
      }
    });

    // The CDN surge from Chicago to Dallas, on top of the evening peak.
    if (m >= mplsSurgeFrom && m < mplsSurgeTo) {
      const shape = Math.min(1, Math.min((m - mplsSurgeFrom) / 1.5, (mplsSurgeTo - m) / 1.5));
      addHop('p-chi', 'p-dal', 52e9 * shape, false);
    }

    mplsLinks.forEach((l, li) => {
      const [a, z] = l.name.split('/')[0].split('<->');
      let up = 1;
      if ((cut && l.name === mplsCutLink) || (peDown && (a === mplsDownPe || z === mplsDownPe))) {
        up = 0;
      }
      linkUp.set([l.name], up);
      ['a-z', 'z-a'].forEach((dir, di) => {
        // Routing protocols, BFD and OAM keep a few Mb/s on every link.
        let offered = load.get(l.name)[dir] + 3e6 * (1 + 0.3 * p.noise1D(step / 12 + (li * 2 + di) + 70));
        if (up === 0) {
          offered = 0;
        }
        // A link carries at most about 98.5 % of its rate; the rest of
        // what is offered is dropped at the sending end (1,250-byte
        // packets on average).
        const carried = Math.min(offered, 0.985 * l.capacity * (1 + 0.004 * p.noise1D(step / 6 + (li * 2 + di))));
        let discards = Math.max(0, offered - carried) / 10000;
        if (carried > 0.9 * l.capacity) {
          discards += ((400 * (carried / l.capacity - 0.9)) / 0.1) * Math.abs(p.noise1D(step / 9 + li));
        }
        linkBps.set([l.name, dir], carried);
        // Discards and LSPs on the core and PE links only, where the map
        // shows them; the CE access links carry plain IP.
        if (a.startsWith('p-') || a.startsWith('pe-')) {
          linkDiscardsPps.set([l.name, dir], discards);
          linkLsps.set([l.name, dir], lsps.get(l.name)[dir]);
        }
      });
    });

    for (const d of mplsDevices) {
      deviceUp.set([d], peDown && d.toLowerCase() === mplsDownPe ? 0 : 1);
    }
  };
}

module.exports = { register };
