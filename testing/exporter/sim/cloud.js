'use strict';

// Simulated hybrid cloud for the cloud demo dashboards (#557): an on-prem data
// centre (core switch, firewall, and a router in a colocation facility)
// connected to an AWS transit gateway (TGW) two ways: a 10G Direct Connect
// (a transit VIF through a Direct Connect gateway) and a site-to-site IPsec
// VPN over the internet, whose two tunnels run at up to 1.25 Gb/s each. The
// TGW attaches four VPCs (prod, staging, shared services, data) and an egress
// VPC, whose NAT gateway sends the VPCs' internet and SaaS traffic out
// through its internet gateway (IGW).
//
// Links are named A<->Z with A on the on-prem side (the TGW side for the VPC
// and egress attachments). Direction "tx" is A to Z, "rx" Z to A.
//
// Routing: prod and data reach on-prem over Direct Connect; staging and
// shared services over the VPN, on tunnel 1 (BGP prefers it; tunnel 2 is
// the backup and carries only keepalives). Every VPC's flows follow the
// compressed day (diurnal, in common.js) with Perlin noise and a 30-second
// burst every 9 minutes, staggered per VPC.
//
// Three faults repeat every hour, on fixed minutes of the hour:
//   - 05-13: VPN tunnel 1 goes down (dead peer detection: its IKE SA is
//     gone). BGP fails over, and staging and shared-services traffic moves
//     to tunnel 2. Tunnel 1's latency, loss and jitter series disappear:
//     there is nothing to probe;
//   - 20-32: the internet path to AWS browns out. Loss on the VPN climbs to
//     about 4.5 % and latency from 24 to about 105 ms at minute 26, then
//     recovers; TCP backs off and the tunnel throughput sags by up to a third.
//     Direct Connect is unaffected;
//   - 40-46: the data VPC's TGW attachment goes down (deleted and re-created
//     in a change). Its traffic stops, and what on-prem still sends it over
//     Direct Connect is dropped at the TGW as no-route drops.

const gm = require('../lib/gomath');
const { SECOND, MINUTE, HOUR, diurnal, inWindow } = require('./common');

// A VPC's flows in bits per second at the middle of the compressed day: to and
// from on-prem, and out to and back from the internet and SaaS.
const vpc = (name, toVPC, fromVPC, egress, egressReturn, overVPN, prefixes) => ({
  name,
  toVPC,
  fromVPC,
  egress,
  egressReturn,
  overVPN,
  prefixes,
});
const cloudVPCs = [
  vpc('VPC-PROD', 1.8e9, 3.2e9, 0.9e9, 2.4e9, false, 6),
  vpc('VPC-STAGE', 0.28e9, 0.34e9, 0.15e9, 0.3e9, true, 4),
  vpc('VPC-SHARED', 0.3e9, 0.24e9, 0.1e9, 0.2e9, true, 3),
  vpc('VPC-DATA', 1.6e9, 0.3e9, 0.05e9, 0.1e9, false, 5),
];

const cloudPeriod = HOUR;

// Tunnel 1 down: minutes 5 to 13.
const cloudTunDownStart = 5 * MINUTE;
const cloudTunDownEnd = 13 * MINUTE;

// The internet brownout: minutes 20 to 32, worst at 26.
const cloudBrownStart = 20 * MINUTE;
const cloudBrownEnd = 32 * MINUTE;

// The data VPC's attachment down: minutes 40 to 46.
const cloudAttachVPC = 'VPC-DATA';
const cloudAttachStart = 40 * MINUTE;
const cloudAttachEnd = 46 * MINUTE;

const cloudTun1 = 'fw<->tgw/tun1';
const cloudTun2 = 'fw<->tgw/tun2';
const cloudDX = 'dx-rtr<->tgw';

const tunnelMax = 1.25e9;

function register(reg) {
  const linkBps = reg.gaugeVec(
    'wm_cloud_link_bps',
    'Simulated hybrid cloud link throughput in bits per second; direction tx = A to Z, rx = Z to A.',
    ['link', 'device', 'peer', 'interface', 'direction']
  );
  const linkStatus = reg.gaugeVec(
    'wm_cloud_link_status',
    "Simulated hybrid cloud link status: a tunnel's IPsec state, a Direct Connect's BGP state, an attachment's state (1 = up, 0 = down).",
    ['link']
  );
  const pathLatencyMs = reg.gaugeVec(
    'wm_cloud_path_latency_ms',
    'Simulated round-trip latency of a VPN tunnel, the Direct Connect, or (link="internet") the internet path to the AWS VPN endpoints, in milliseconds. Absent while the path is down.',
    ['link']
  );
  const pathLossPct = reg.gaugeVec(
    'wm_cloud_path_loss_pct',
    'Simulated packet loss of a VPN tunnel, the Direct Connect, or (link="internet") the internet path to the AWS VPN endpoints, in percent. Absent while the path is down.',
    ['link']
  );
  const pathSLAStatus = reg.gaugeVec(
    'wm_cloud_path_sla_status',
    'Simulated state of a VPN tunnel or the Direct Connect against its SLA: 1 = up and within SLA, 0.5 = up but loss at or above 1 %, 0 = down (#557).',
    ['link']
  );
  const pathJitterMs = reg.gaugeVec(
    'wm_cloud_path_jitter_ms',
    'Simulated jitter of a VPN tunnel, the Direct Connect, or (link="internet") the internet path to the AWS VPN endpoints, in milliseconds. Absent while the path is down.',
    ['link']
  );
  const bgpPrefixes = reg.gaugeVec(
    'wm_cloud_bgp_prefixes',
    'Simulated BGP prefixes received from AWS over a VPN tunnel or the Direct Connect (0 while the session is down).',
    ['link']
  );
  // The bridge only forwards labelled series, so the single-instance gauges
  // carry the device they belong to.
  const tgwNoRouteDropsPps = reg.gaugeVec(
    'wm_cloud_tgw_noroute_drops_pps',
    'Simulated packets per second the transit gateway drops for want of a route (PacketDropCountNoRoute).',
    ['device']
  );
  const natConnections = reg.gaugeVec(
    'wm_cloud_nat_active_connections',
    'Simulated concurrent connections through the NAT gateway (ActiveConnectionCount).',
    ['device']
  );
  const natPortErrors = reg.gaugeVec(
    'wm_cloud_nat_port_alloc_errors',
    'Simulated NAT gateway port allocation errors per second (ErrorPortAllocation).',
    ['device']
  );

  function cloudSet(link, a, z, iface, tx, rx, up) {
    let status = 1;
    if (!up) {
      status = 0;
      tx = 0;
      rx = 0;
    }
    linkStatus.set([link], status);
    linkBps.set([link, a, z, iface, 'tx'], tx);
    linkBps.set([link, a, z, iface, 'rx'], rx);
  }

  return function simulateCloud(p, step, nowMs) {
    const phase = nowMs % cloudPeriod;
    const inRange = (start, end) => phase >= start && phase < end;
    const day = diurnal(gm, nowMs);
    const t = step;

    const tun1Up = !inRange(cloudTunDownStart, cloudTunDownEnd);
    const attachUp = !inRange(cloudAttachStart, cloudAttachEnd);

    // The brownout: a triangle from 0 at minute 20 to 1 at 26 and back to 0
    // at 32.
    let brown = 0;
    if (inRange(cloudBrownStart, cloudBrownEnd)) {
      const mid = (cloudBrownStart + cloudBrownEnd) / 2;
      brown = 1 - Math.abs(phase - mid) / (mid - cloudBrownStart);
    }
    const inetLoss =
      0.05 + 0.05 * Math.abs(p.noise2D(t / 20, 1300)) + 4.4 * brown * (1 + 0.15 * p.noise2D(t / 6, 1301));
    const inetLatency = 24 + 2 * p.noise2D(t / 30, 1302) + 80 * brown * (1 + 0.1 * p.noise2D(t / 8, 1303));
    const inetJitter = 1.5 + 0.8 * Math.abs(p.noise2D(t / 15, 1304)) + 26 * brown * (1 + 0.2 * p.noise2D(t / 5, 1305));
    // TCP over a lossy path backs off: up to a third less through the tunnels.
    const vpnGoodput = 1 - 0.33 * brown;

    let dxTo = 0;
    let dxFrom = 0;
    let vpnTo = 0;
    let vpnFrom = 0;
    let egress = 0;
    let egressReturn = 0;
    let noRoute = 0;
    cloudVPCs.forEach((v, vi) => {
      const seed = vi * 10 + 1200;
      let burst = 1;
      if (inWindow(nowMs - vi * 131 * SECOND, 9 * MINUTE, 30 * SECOND)) {
        burst = 1.6;
      }
      const scale = (bps, s) => bps * day * burst * (1 + 0.3 * p.noise2D(t / 70, seed + s));
      let toVPC = scale(v.toVPC, 0);
      let fromVPC = scale(v.fromVPC, 1);
      let eg = scale(v.egress, 2);
      let egRet = scale(v.egressReturn, 3);
      if (v.overVPN) {
        toVPC *= vpnGoodput;
        fromVPC *= vpnGoodput;
      }

      const up = !(v.name === cloudAttachVPC && !attachUp);
      // What on-prem sends to the VPC, and what reaches it.
      let attachTo = toVPC;
      if (!up) {
        // The Direct Connect gateway still advertises the VPC's CIDR (see
        // the prefixes below), so on-prem keeps sending to it over its
        // path. The TGW has no route for it any more and drops it (about
        // 900-byte packets), and nothing comes back.
        noRoute += toVPC / 7200;
        attachTo = 0;
        fromVPC = 0;
        eg = 0;
        egRet = 0;
      }
      if (v.overVPN) {
        vpnTo += toVPC;
        vpnFrom += fromVPC;
      } else {
        dxTo += toVPC;
        dxFrom += fromVPC;
      }
      egress += eg;
      egressReturn += egRet;

      const link = 'tgw<->' + v.name.toLowerCase();
      // Into the VPC: from on-prem and back from the internet; out of it:
      // to on-prem and out to the internet.
      cloudSet(link, 'TGW', v.name, 'tgw-attach-' + v.name.toLowerCase(), attachTo + egRet, fromVPC + eg, up);
    });

    // The VPN: tunnel 1 carries it all while it is up; BGP keepalives and a
    // few health probes keep tunnel 2 just above zero.
    const keepalive = 40e3 * (1 + 0.2 * p.noise2D(t / 10, 1310));
    let tun1To = vpnTo;
    let tun1From = vpnFrom;
    let tun2To = keepalive;
    let tun2From = keepalive;
    if (!tun1Up) {
      tun1To = 0;
      tun1From = 0;
      tun2To = vpnTo + keepalive;
      tun2From = vpnFrom + keepalive;
    }
    cloudSet(cloudTun1, 'FW', 'TGW', 'aws-tun1', Math.min(tun1To, tunnelMax), Math.min(tun1From, tunnelMax), tun1Up);
    cloudSet(cloudTun2, 'FW', 'TGW', 'aws-tun2', Math.min(tun2To, tunnelMax), Math.min(tun2From, tunnelMax), true);
    cloudSet(cloudDX, 'DX-RTR', 'TGW', 'Te0/1/0', dxTo, dxFrom, true);

    // On-prem: the firewall carries the VPN, the colocation router Direct
    // Connect. Some on-prem traffic of their own rides along.
    cloudSet('core<->fw', 'CORE', 'FW', 'Ethernet1/1', vpnTo + 0.6e9 * day, vpnFrom + 0.9e9 * day, true);
    cloudSet('core<->dx-rtr', 'CORE', 'DX-RTR', 'Ethernet1/2', dxTo + 0.05e9, dxFrom + 0.05e9, true);

    // The egress VPC: TGW to the NAT gateway, the NAT gateway to the IGW, and
    // the IGW out to the internet and SaaS.
    cloudSet('tgw<->nat-gw', 'TGW', 'NAT-GW', 'tgw-attach-egress', egress, egressReturn, true);
    cloudSet('nat-gw<->igw', 'NAT-GW', 'IGW', 'eni-natgw', egress, egressReturn, true);
    cloudSet('igw<->saas', 'IGW', 'SAAS', 'igw', egress, egressReturn, true);

    // Path probes: the internet path to the AWS VPN endpoints, each tunnel
    // through it, and Direct Connect; none through a tunnel that is down.
    // Tunnel 2 lands on another AWS endpoint, a few milliseconds further away.
    const paths = [
      { link: 'internet', up: true, latency: inetLatency, loss: inetLoss, jitter: inetJitter },
      { link: cloudTun1, up: tun1Up, latency: inetLatency + 3, loss: inetLoss, jitter: inetJitter },
      { link: cloudTun2, up: true, latency: inetLatency + 5, loss: inetLoss * 1.05, jitter: inetJitter * 1.1 },
      {
        link: cloudDX,
        up: true,
        latency: 9 + 0.6 * p.noise2D(t / 25, 1320),
        loss: 0,
        jitter: 0.3 + 0.1 * Math.abs(p.noise2D(t / 12, 1321)),
      },
    ];
    // The prefixes AWS advertises over each path. Direct Connect: the allowed
    // prefixes set on the Direct Connect gateway's association, every VPC's
    // CIDR whatever the state of its attachment. The VPN: the TGW route
    // table's propagated routes, without a VPC whose attachment is down.
    let prefixes = 0;
    let attachPrefixes = 0;
    for (const v of cloudVPCs) {
      prefixes += v.prefixes;
      if (v.name === cloudAttachVPC) {
        attachPrefixes = v.prefixes;
      }
    }
    for (const path of paths) {
      if (path.link !== 'internet') {
        let sla = 1;
        if (!path.up) {
          sla = 0;
        } else if (path.loss >= 1) {
          sla = 0.5;
        }
        pathSLAStatus.set([path.link], sla);
      }
      if (!path.up) {
        pathLatencyMs.delete([path.link]);
        pathLossPct.delete([path.link]);
        pathJitterMs.delete([path.link]);
        bgpPrefixes.set([path.link], 0);
        continue;
      }
      pathLatencyMs.set([path.link], path.latency);
      pathLossPct.set([path.link], path.loss);
      pathJitterMs.set([path.link], path.jitter);
      if (path.link === 'internet') {
        continue;
      }
      let got = prefixes;
      if (!attachUp && path.link !== cloudDX) {
        got -= attachPrefixes;
      }
      bgpPrefixes.set([path.link], got);
    }

    tgwNoRouteDropsPps.set(['TGW'], noRoute);
    // About one connection per 25 kb/s of egress, and the odd port
    // allocation error once a single destination gets busy.
    const conns = egress / 25e3;
    natConnections.set(['NAT-GW'], conns);
    natPortErrors.set(['NAT-GW'], (Math.max(0, conns - 80e3) / 2e3) * Math.abs(p.noise2D(t / 10, 1330)));
  };
}

module.exports = { register };
