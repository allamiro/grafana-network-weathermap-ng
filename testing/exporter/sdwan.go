package main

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

import (
	"math"
	"time"

	"github.com/aquilax/go-perlin"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var (
	wmSdwanTunnelBps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sdwan_tunnel_bps",
		Help: "Simulated SD-WAN tunnel throughput in bits per second (direction to-hub or to-branch).",
	}, []string{"tunnel", "direction"})
	wmSdwanTunnelLatencyMs = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sdwan_tunnel_latency_ms",
		Help: "Simulated SD-WAN tunnel one-way latency in milliseconds, from the edges' probes (0 while the tunnel is down).",
	}, []string{"tunnel", "direction"})
	wmSdwanTunnelLossPct = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sdwan_tunnel_loss_pct",
		Help: "Simulated SD-WAN tunnel packet loss in percent, from the edges' probes (100 while the tunnel is down).",
	}, []string{"tunnel", "direction"})
	wmSdwanTunnelJitterMs = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sdwan_tunnel_jitter_ms",
		Help: "Simulated SD-WAN tunnel jitter in milliseconds, from the edges' probes (0 while the tunnel is down).",
	}, []string{"tunnel", "direction"})
	wmSdwanTunnelSlaClass = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sdwan_tunnel_sla_class",
		Help: "Simulated strictest SLA class the tunnel meets in this direction (2 = voice, 1 = business, 0 = default only).",
	}, []string{"tunnel", "direction"})
	wmSdwanTunnelUp = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sdwan_tunnel_up",
		Help: "Simulated SD-WAN tunnel BFD state (1 = up, 0 = down).",
	}, []string{"tunnel"})
	wmSdwanLinkBps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sdwan_link_bps",
		Help: "Simulated throughput of the SD-WAN hub's circuits and LAN links in bits per second (direction to-branch or to-hub).",
	}, []string{"link", "direction"})
	wmSdwanLinkUp = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sdwan_link_up",
		Help: "Simulated operational status of the SD-WAN hub's circuits and LAN links (1 = up, 0 = down).",
	}, []string{"link"})
	wmSdwanTunnelsUp = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sdwan_tunnels_up",
		Help: "Simulated number of SD-WAN tunnels up on the device.",
	}, []string{"device"})
)

// One branch: its peak download demand, its circuits (0 = none) and the base
// one-way latency of each to the hub. Upload is about 28 % of download.
type sdwanBranch struct {
	id             string
	peak           float64 // b/s from the hub at the busiest hour
	mpls           float64 // symmetric MPLS circuit, b/s
	bbDown, bbUp   float64 // broadband circuit, b/s
	lteDown, lteUp float64 // LTE, b/s (what the cell delivers)
	east           bool    // behind the carrier's east PE (the brownout)
	latMpls, latBb float64 // ms, one way
	backup         bool    // sends a nightly backup to the hub
}

var sdwanBranches = []sdwanBranch{
	{id: "br-nyc", peak: 320e6, mpls: 200e6, bbDown: 1000e6, bbUp: 100e6, east: true, latMpls: 6, latBb: 9, backup: true},
	{id: "br-bos", peak: 150e6, mpls: 100e6, bbDown: 500e6, bbUp: 50e6, east: true, latMpls: 9, latBb: 13},
	{id: "br-phl", peak: 120e6, mpls: 100e6, bbDown: 300e6, bbUp: 30e6, east: true, latMpls: 5, latBb: 8},
	{id: "br-atl", peak: 160e6, mpls: 100e6, bbDown: 500e6, bbUp: 50e6, east: true, latMpls: 14, latBb: 18, backup: true},
	{id: "br-chi", peak: 240e6, mpls: 200e6, bbDown: 500e6, bbUp: 50e6, latMpls: 13, latBb: 17},
	{id: "br-dal", peak: 170e6, mpls: 100e6, bbDown: 500e6, bbUp: 50e6, latMpls: 21, latBb: 26, backup: true},
	{id: "br-sea", peak: 140e6, mpls: 100e6, bbDown: 500e6, bbUp: 50e6, lteDown: 100e6, lteUp: 30e6, latMpls: 34, latBb: 39},
	{id: "br-phx", peak: 45e6, mpls: 50e6, lteDown: 100e6, lteUp: 30e6, latMpls: 29},
}

// A business day, hour by hour (0 = midnight), as a fraction of the peak.
var sdwanBusinessDay = []float64{
	0.12, 0.10, 0.10, 0.10, 0.10, 0.12, 0.18, 0.35, 0.65, 0.88, 0.97, 1.00,
	0.85, 0.92, 1.00, 0.97, 0.90, 0.70, 0.45, 0.30, 0.22, 0.18, 0.15, 0.13,
}

// The simulated hour of the day: one wall-clock hour is one day.
func sdwanHour(now time.Time) float64 {
	return 24 * float64(now.UnixMilli()%time.Hour.Milliseconds()) / float64(time.Hour.Milliseconds())
}

// sdwanInterpDay reads a 24-entry day profile at a fractional hour.
func sdwanInterpDay(profile []float64, h float64) float64 {
	i := int(math.Floor(h)) % 24
	f := h - math.Floor(h)
	return profile[i]*(1-f) + profile[(i+1)%24]*f
}

// The fault windows, as minutes of the hour.
const (
	sdwanTunnelDownFrom, sdwanTunnelDownTo = 14.0, 19.0 // br-chi/inet down
	sdwanBrownoutFrom, sdwanBrownoutTo     = 24.0, 34.0 // east MPLS brownout
	sdwanSteerFrom, sdwanSteerTo           = 25.5, 36.5 // app-aware steering to broadband
	sdwanFiberCutFrom, sdwanFiberCutTo     = 38.0, 45.0 // br-sea on LTE alone
)

// The SLA classes: voice needs latency <= 100 ms, loss <= 1 % and jitter
// <= 30 ms; business 200 ms, 3 % and 50 ms.
func sdwanSlaClass(lat, loss, jitter float64) float64 {
	switch {
	case lat <= 100 && loss <= 1 && jitter <= 30:
		return 2
	case lat <= 200 && loss <= 3 && jitter <= 50:
		return 1
	}
	return 0
}

// brownoutShape is 0 outside the brownout, ramps to 1 over its first two
// minutes, holds, and ramps back to 0 over its last two.
func brownoutShape(m float64) float64 {
	if m < sdwanBrownoutFrom || m >= sdwanBrownoutTo {
		return 0
	}
	return math.Min(1, math.Min((m-sdwanBrownoutFrom)/2, (sdwanBrownoutTo-m)/2))
}

func simulateSDWAN(p *perlin.Perlin, step int, now time.Time) {
	m := float64(now.UnixMilli()%time.Hour.Milliseconds()) / 60000
	h := sdwanHour(now)
	day := sdwanInterpDay(sdwanBusinessDay, h)
	brown := brownoutShape(m)
	steer := m >= sdwanSteerFrom && m < sdwanSteerTo
	fiberCut := m >= sdwanFiberCutFrom && m < sdwanFiberCutTo
	chiInetDown := m >= sdwanTunnelDownFrom && m < sdwanTunnelDownTo

	type sums struct{ down, up float64 }
	hub := map[string]*sums{"mpls": {}, "inet": {}, "lte": {}}
	edgeTunnels := map[string]float64{"dc-edge-1": 0, "dc-edge-2": 0}

	for bi, b := range sdwanBranches {
		seed := float64(bi)*7 + 900
		demand := b.peak * day * (1 + 0.12*p.Noise2D(float64(step)/70, seed))
		// A short burst every 11 minutes, staggered per branch.
		if inWindow(now.Add(-time.Duration(bi)*83*time.Second), 11*time.Minute, 40*time.Second) {
			demand *= 1.45
		}
		upRatio := 0.28 * (1 + 0.15*p.Noise2D(float64(step)/90, seed+3))

		// Which tunnels can carry traffic right now.
		mplsUp := b.mpls > 0 && !(b.id == "br-sea" && fiberCut)
		inetUp := b.bbDown > 0 && !(b.id == "br-sea" && fiberCut) && !(b.id == "br-chi" && chiInetDown)
		lteUp := b.lteDown > 0

		// The share of the branch's traffic on each tunnel. Voice, video and
		// ERP (45 %) prefer MPLS, the rest goes over broadband; a branch
		// without broadband sends everything over MPLS. LTE only carries
		// traffic when nothing else is up.
		mplsShare, inetShare, lteShare := 0.0, 0.0, 0.0
		switch {
		case mplsUp && inetUp:
			mplsShare = 0.45
			if b.east && steer {
				mplsShare = 0.08 // only default-class traffic is left on MPLS
			}
			inetShare = 1 - mplsShare
		case mplsUp:
			mplsShare = 1
		case inetUp:
			inetShare = 1
		case lteUp:
			lteShare = 1
		}

		backupUp := 0.0
		if b.backup && h >= 1 && h < 3 && mplsUp {
			// Nightly backup to the hub, over MPLS, ramping in and out.
			backupUp = 0.55 * b.mpls * math.Min(1, math.Min((h-1)/0.3, (3-h)/0.3))
		}

		tunnels := []struct {
			transport      string
			up             bool
			share          float64
			capDown, capUp float64
			lat, jit, loss float64
			extraUp        float64
		}{
			{"mpls", mplsUp, mplsShare, b.mpls, b.mpls, b.latMpls, 1.5, 0.02, backupUp},
			{"inet", inetUp, inetShare, b.bbDown, b.bbUp, b.latBb, 4, 0.08, 0},
			{"lte", lteUp, lteShare, b.lteDown, b.lteUp, 48, 11, 0.3, 0},
		}
		tunnelsUp := 0.0
		for ti, t := range tunnels {
			if t.capDown == 0 {
				continue
			}
			name := b.id + "/" + t.transport
			tseed := seed + float64(ti)*31
			if !t.up {
				// BFD down: the tunnel carries nothing and its probes are lost.
				wmSdwanTunnelUp.WithLabelValues(name).Set(0)
				for _, dir := range []string{"to-hub", "to-branch"} {
					wmSdwanTunnelBps.WithLabelValues(name, dir).Set(0)
					wmSdwanTunnelLatencyMs.WithLabelValues(name, dir).Set(0)
					wmSdwanTunnelJitterMs.WithLabelValues(name, dir).Set(0)
					wmSdwanTunnelLossPct.WithLabelValues(name, dir).Set(100)
					wmSdwanTunnelSlaClass.WithLabelValues(name, dir).Set(0)
				}
				continue
			}
			tunnelsUp++
			if t.transport == "mpls" {
				edgeTunnels["dc-edge-1"]++
			} else {
				edgeTunnels["dc-edge-2"]++
			}
			wmSdwanTunnelUp.WithLabelValues(name).Set(1)

			down := demand * t.share
			upBps := demand*upRatio*t.share + t.extraUp
			if t.share == 0 {
				// An idle tunnel still carries BFD probes and control traffic.
				down = 45e3 * (1 + 0.2*p.Noise1D(float64(step)/20+tseed))
				upBps = 40e3 * (1 + 0.2*p.Noise1D(float64(step)/20+tseed+1))
			}
			// A circuit carries at most about 97 % of its rate.
			down = math.Min(down, 0.97*t.capDown*(1+0.01*p.Noise1D(float64(step)/5+tseed)))
			upBps = math.Min(upBps, 0.97*t.capUp*(1+0.01*p.Noise1D(float64(step)/5+tseed+2)))
			wmSdwanTunnelBps.WithLabelValues(name, "to-branch").Set(down)
			wmSdwanTunnelBps.WithLabelValues(name, "to-hub").Set(upBps)
			hub[t.transport].down += down
			hub[t.transport].up += upBps

			for di, dir := range []string{"to-hub", "to-branch"} {
				util := upBps / t.capUp
				if dir == "to-branch" {
					util = down / t.capDown
				}
				dseed := tseed + float64(di)*13
				// Queues build up as a circuit fills: latency, jitter and,
				// past 95 %, loss.
				queue := math.Pow(math.Max(0, util-0.8)/0.2, 2)
				lat := t.lat*(1+0.08*p.Noise2D(float64(step)/40, dseed)) + 60*queue
				jit := t.jit*(1+0.3*math.Abs(p.Noise2D(float64(step)/25, dseed+5))) + 30*queue
				loss := t.loss * (1 + math.Abs(p.Noise2D(float64(step)/30, dseed+7)))
				if util > 0.95 {
					loss += 1.2 * (util - 0.95) / 0.05
				}
				if t.transport == "mpls" && b.east {
					lat += 140 * brown
					jit += 38 * brown
					loss += 4.5 * brown * (1 + 0.15*p.Noise1D(float64(step)/8+dseed))
				}
				wmSdwanTunnelLatencyMs.WithLabelValues(name, dir).Set(lat)
				wmSdwanTunnelJitterMs.WithLabelValues(name, dir).Set(jit)
				wmSdwanTunnelLossPct.WithLabelValues(name, dir).Set(loss)
				wmSdwanTunnelSlaClass.WithLabelValues(name, dir).Set(sdwanSlaClass(lat, loss, jit))
			}
		}
		wmSdwanTunnelsUp.WithLabelValues(b.id).Set(tunnelsUp)
	}

	// The hub: each edge's circuit carries its tunnels plus IPsec overhead,
	// and the LAN links from the core switch carry the same traffic without it.
	const overhead = 1.08
	circuits := []struct {
		link      string
		transport []string
		factor    float64
	}{
		{"dc-edge-1<->mpls", []string{"mpls"}, overhead},
		{"dc-edge-2<->inet", []string{"inet"}, overhead},
		{"dc-edge-2<->lte", []string{"lte"}, overhead},
		{"dc-core<->dc-edge-1", []string{"mpls"}, 1},
		{"dc-core<->dc-edge-2", []string{"inet", "lte"}, 1},
	}
	for _, c := range circuits {
		down, up := 0.0, 0.0
		for _, t := range c.transport {
			down += hub[t].down
			up += hub[t].up
		}
		wmSdwanLinkUp.WithLabelValues(c.link).Set(1)
		wmSdwanLinkBps.WithLabelValues(c.link, "to-branch").Set(down * c.factor)
		wmSdwanLinkBps.WithLabelValues(c.link, "to-hub").Set(up * c.factor)
	}
	for dev, n := range edgeTunnels {
		wmSdwanTunnelsUp.WithLabelValues(dev).Set(n)
	}
}
