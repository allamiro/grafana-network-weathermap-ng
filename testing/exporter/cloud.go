package main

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
// compressed day (diurnal, in main.go) with Perlin noise and a 30-second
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

import (
	"math"
	"strings"
	"time"

	"github.com/aquilax/go-perlin"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var (
	wmCloudLinkBps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_cloud_link_bps",
		Help: "Simulated hybrid cloud link throughput in bits per second; direction tx = A to Z, rx = Z to A.",
	}, []string{"link", "device", "peer", "interface", "direction"})
	wmCloudLinkStatus = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_cloud_link_status",
		Help: "Simulated hybrid cloud link status: a tunnel's IPsec state, a Direct Connect's BGP state, an attachment's state (1 = up, 0 = down).",
	}, []string{"link"})
	wmCloudPathLatencyMs = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_cloud_path_latency_ms",
		Help: "Simulated round-trip latency of a VPN tunnel, the Direct Connect, or (link=\"internet\") the internet path to the AWS VPN endpoints, in milliseconds. Absent while the path is down.",
	}, []string{"link"})
	wmCloudPathLossPct = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_cloud_path_loss_pct",
		Help: "Simulated packet loss of a VPN tunnel, the Direct Connect, or (link=\"internet\") the internet path to the AWS VPN endpoints, in percent. Absent while the path is down.",
	}, []string{"link"})
	wmCloudPathSLAStatus = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_cloud_path_sla_status",
		Help: "Simulated state of a VPN tunnel or the Direct Connect against its SLA: 1 = up and within SLA, 0.5 = up but loss at or above 1 %, 0 = down (#557).",
	}, []string{"link"})
	wmCloudPathJitterMs = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_cloud_path_jitter_ms",
		Help: "Simulated jitter of a VPN tunnel, the Direct Connect, or (link=\"internet\") the internet path to the AWS VPN endpoints, in milliseconds. Absent while the path is down.",
	}, []string{"link"})
	wmCloudBgpPrefixes = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_cloud_bgp_prefixes",
		Help: "Simulated BGP prefixes received from AWS over a VPN tunnel or the Direct Connect (0 while the session is down).",
	}, []string{"link"})
	// The bridge only forwards labelled series, so the single-instance gauges
	// carry the device they belong to.
	wmCloudTgwNoRouteDropsPps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_cloud_tgw_noroute_drops_pps",
		Help: "Simulated packets per second the transit gateway drops for want of a route (PacketDropCountNoRoute).",
	}, []string{"device"})
	wmCloudNatConnections = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_cloud_nat_active_connections",
		Help: "Simulated concurrent connections through the NAT gateway (ActiveConnectionCount).",
	}, []string{"device"})
	wmCloudNatPortErrors = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_cloud_nat_port_alloc_errors",
		Help: "Simulated NAT gateway port allocation errors per second (ErrorPortAllocation).",
	}, []string{"device"})
)

// A VPC's flows in bits per second at the middle of the compressed day: to and
// from on-prem, and out to and back from the internet and SaaS.
type cloudVPC struct {
	name                 string
	toVPC, fromVPC       float64
	egress, egressReturn float64
	overVPN              bool
	prefixes             float64
}

var cloudVPCs = []cloudVPC{
	{"VPC-PROD", 1.8e9, 3.2e9, 0.9e9, 2.4e9, false, 6},
	{"VPC-STAGE", 0.28e9, 0.34e9, 0.15e9, 0.30e9, true, 4},
	{"VPC-SHARED", 0.30e9, 0.24e9, 0.10e9, 0.20e9, true, 3},
	{"VPC-DATA", 1.6e9, 0.3e9, 0.05e9, 0.10e9, false, 5},
}

const cloudPeriod = time.Hour

// Tunnel 1 down: minutes 5 to 13.
const cloudTunDownStart, cloudTunDownEnd = 5 * time.Minute, 13 * time.Minute

// The internet brownout: minutes 20 to 32, worst at 26.
const cloudBrownStart, cloudBrownEnd = 20 * time.Minute, 32 * time.Minute

// The data VPC's attachment down: minutes 40 to 46.
const cloudAttachVPC = "VPC-DATA"
const cloudAttachStart, cloudAttachEnd = 40 * time.Minute, 46 * time.Minute

const (
	cloudTun1 = "fw<->tgw/tun1"
	cloudTun2 = "fw<->tgw/tun2"
	cloudDX   = "dx-rtr<->tgw"
)

func cloudSet(link, a, z, iface string, tx, rx float64, up bool) {
	status := 1.0
	if !up {
		status, tx, rx = 0, 0, 0
	}
	wmCloudLinkStatus.WithLabelValues(link).Set(status)
	wmCloudLinkBps.WithLabelValues(link, a, z, iface, "tx").Set(tx)
	wmCloudLinkBps.WithLabelValues(link, a, z, iface, "rx").Set(rx)
}

func simulateCloud(p *perlin.Perlin, step int, now time.Time) {
	phase := time.Duration(now.UnixMilli()%cloudPeriod.Milliseconds()) * time.Millisecond
	in := func(start, end time.Duration) bool { return phase >= start && phase < end }
	day := diurnal(now)
	t := float64(step)

	tun1Up := !in(cloudTunDownStart, cloudTunDownEnd)
	attachUp := !in(cloudAttachStart, cloudAttachEnd)

	// The brownout: a triangle from 0 at minute 20 to 1 at 26 and back to 0
	// at 32.
	brown := 0.0
	if in(cloudBrownStart, cloudBrownEnd) {
		mid := (cloudBrownStart + cloudBrownEnd) / 2
		brown = 1 - math.Abs(float64(phase-mid))/float64(mid-cloudBrownStart)
	}
	inetLoss := 0.05 + 0.05*math.Abs(p.Noise2D(t/20, 1300)) + 4.4*brown*(1+0.15*p.Noise2D(t/6, 1301))
	inetLatency := 24 + 2*p.Noise2D(t/30, 1302) + 80*brown*(1+0.1*p.Noise2D(t/8, 1303))
	inetJitter := 1.5 + 0.8*math.Abs(p.Noise2D(t/15, 1304)) + 26*brown*(1+0.2*p.Noise2D(t/5, 1305))
	// TCP over a lossy path backs off: up to a third less through the tunnels.
	vpnGoodput := 1 - 0.33*brown

	var dxTo, dxFrom, vpnTo, vpnFrom, egress, egressReturn, noRoute float64
	for vi, v := range cloudVPCs {
		seed := float64(vi)*10 + 1200
		burst := 1.0
		if inWindow(now.Add(-time.Duration(vi)*131*time.Second), 9*time.Minute, 30*time.Second) {
			burst = 1.6
		}
		scale := func(bps, s float64) float64 { return bps * day * burst * (1 + 0.3*p.Noise2D(t/70, seed+s)) }
		toVPC, fromVPC := scale(v.toVPC, 0), scale(v.fromVPC, 1)
		eg, egRet := scale(v.egress, 2), scale(v.egressReturn, 3)
		if v.overVPN {
			toVPC *= vpnGoodput
			fromVPC *= vpnGoodput
		}

		up := !(v.name == cloudAttachVPC && !attachUp)
		// What on-prem sends to the VPC, and what reaches it.
		attachTo := toVPC
		if !up {
			// The Direct Connect gateway still advertises the VPC's CIDR (see
			// the prefixes below), so on-prem keeps sending to it over its
			// path. The TGW has no route for it any more and drops it (about
			// 900-byte packets), and nothing comes back.
			noRoute += toVPC / (900 * 8)
			attachTo, fromVPC, eg, egRet = 0, 0, 0, 0
		}
		if v.overVPN {
			vpnTo += toVPC
			vpnFrom += fromVPC
		} else {
			dxTo += toVPC
			dxFrom += fromVPC
		}
		egress += eg
		egressReturn += egRet

		link := "tgw<->" + strings.ToLower(v.name)
		// Into the VPC: from on-prem and back from the internet; out of it:
		// to on-prem and out to the internet.
		cloudSet(link, "TGW", v.name, "tgw-attach-"+strings.ToLower(v.name), attachTo+egRet, fromVPC+eg, up)
	}

	// The VPN: tunnel 1 carries it all while it is up; BGP keepalives and a
	// few health probes keep tunnel 2 just above zero.
	keepalive := 40e3 * (1 + 0.2*p.Noise2D(t/10, 1310))
	tun1To, tun1From, tun2To, tun2From := vpnTo, vpnFrom, keepalive, keepalive
	if !tun1Up {
		tun1To, tun1From = 0, 0
		tun2To, tun2From = vpnTo+keepalive, vpnFrom+keepalive
	}
	const tunnelMax = 1.25e9
	cloudSet(cloudTun1, "FW", "TGW", "aws-tun1", math.Min(tun1To, tunnelMax), math.Min(tun1From, tunnelMax), tun1Up)
	cloudSet(cloudTun2, "FW", "TGW", "aws-tun2", math.Min(tun2To, tunnelMax), math.Min(tun2From, tunnelMax), true)
	cloudSet(cloudDX, "DX-RTR", "TGW", "Te0/1/0", dxTo, dxFrom, true)

	// On-prem: the firewall carries the VPN, the colocation router Direct
	// Connect. Some on-prem traffic of their own rides along.
	cloudSet("core<->fw", "CORE", "FW", "Ethernet1/1", vpnTo+0.6e9*day, vpnFrom+0.9e9*day, true)
	cloudSet("core<->dx-rtr", "CORE", "DX-RTR", "Ethernet1/2", dxTo+0.05e9, dxFrom+0.05e9, true)

	// The egress VPC: TGW to the NAT gateway, the NAT gateway to the IGW, and
	// the IGW out to the internet and SaaS.
	cloudSet("tgw<->nat-gw", "TGW", "NAT-GW", "tgw-attach-egress", egress, egressReturn, true)
	cloudSet("nat-gw<->igw", "NAT-GW", "IGW", "eni-natgw", egress, egressReturn, true)
	cloudSet("igw<->saas", "IGW", "SAAS", "igw", egress, egressReturn, true)

	// Path probes: the internet path to the AWS VPN endpoints, each tunnel
	// through it, and Direct Connect; none through a tunnel that is down.
	// Tunnel 2 lands on another AWS endpoint, a few milliseconds further away.
	paths := []struct {
		link    string
		up      bool
		latency float64
		loss    float64
		jitter  float64
	}{
		{"internet", true, inetLatency, inetLoss, inetJitter},
		{cloudTun1, tun1Up, inetLatency + 3, inetLoss, inetJitter},
		{cloudTun2, true, inetLatency + 5, inetLoss * 1.05, inetJitter * 1.1},
		{cloudDX, true, 9 + 0.6*p.Noise2D(t/25, 1320), 0, 0.3 + 0.1*math.Abs(p.Noise2D(t/12, 1321))},
	}
	// The prefixes AWS advertises over each path. Direct Connect: the allowed
	// prefixes set on the Direct Connect gateway's association, every VPC's
	// CIDR whatever the state of its attachment. The VPN: the TGW route
	// table's propagated routes, without a VPC whose attachment is down.
	prefixes, attachPrefixes := 0.0, 0.0
	for _, v := range cloudVPCs {
		prefixes += v.prefixes
		if v.name == cloudAttachVPC {
			attachPrefixes = v.prefixes
		}
	}
	for _, path := range paths {
		if path.link != "internet" {
			sla := 1.0
			if !path.up {
				sla = 0
			} else if path.loss >= 1 {
				sla = 0.5
			}
			wmCloudPathSLAStatus.WithLabelValues(path.link).Set(sla)
		}
		if !path.up {
			wmCloudPathLatencyMs.DeleteLabelValues(path.link)
			wmCloudPathLossPct.DeleteLabelValues(path.link)
			wmCloudPathJitterMs.DeleteLabelValues(path.link)
			wmCloudBgpPrefixes.WithLabelValues(path.link).Set(0)
			continue
		}
		wmCloudPathLatencyMs.WithLabelValues(path.link).Set(path.latency)
		wmCloudPathLossPct.WithLabelValues(path.link).Set(path.loss)
		wmCloudPathJitterMs.WithLabelValues(path.link).Set(path.jitter)
		if path.link == "internet" {
			continue
		}
		got := prefixes
		if !attachUp && path.link != cloudDX {
			got -= attachPrefixes
		}
		wmCloudBgpPrefixes.WithLabelValues(path.link).Set(got)
	}

	wmCloudTgwNoRouteDropsPps.WithLabelValues("TGW").Set(noRoute)
	// About one connection per 25 kb/s of egress, and the odd port
	// allocation error once a single destination gets busy.
	conns := egress / 25e3
	wmCloudNatConnections.WithLabelValues("NAT-GW").Set(conns)
	wmCloudNatPortErrors.WithLabelValues("NAT-GW").Set(math.Max(0, conns-80e3) / 2e3 * math.Abs(p.Noise2D(t/10, 1330)))
}
