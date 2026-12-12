package main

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

import (
	"math"
	"time"

	"github.com/aquilax/go-perlin"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var (
	wmIxLinkBps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ix_link_bps",
		Help: "Simulated IX port, PNI and transit throughput in bits per second (direction a-z or z-a).",
	}, []string{"link", "direction"})
	wmIxLinkUp = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ix_link_up",
		Help: "Simulated IX link operational status (1 = up, 0 = down).",
	}, []string{"link"})
	wmIxLinkDiscardsPps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ix_link_discards_pps",
		Help: "Simulated output discards on the sending end of an IX port, in packets per second.",
	}, []string{"link", "direction"})
	wmIxBgpPrefixes = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ix_bgp_prefixes",
		Help: "Simulated prefixes on a route-server BGP session (direction advertised or received).",
	}, []string{"session", "direction"})
	wmIxBgpUp = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ix_bgp_up",
		Help: "Simulated route-server BGP session state (1 = Established, 0 = down).",
	}, []string{"session"})
	wmIxBgpState = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ix_bgp_state",
		Help: "Simulated raw BGP FSM state of a route-server session, like bgpPeerState (1 = idle ... 6 = established).",
	}, []string{"session"})
)

// One member of the IX besides Northwind: the switch its port is on, the port
// speed, its peak traffic to and from the IX, and what Northwind receives
// from it over the IX at its peak (0 for the PNI peers, whose traffic to
// Northwind goes over the PNI).
type ixMember struct {
	id        string
	sw        string
	port      float64
	peakIn    float64 // IX -> member at the peak, b/s
	peakOut   float64 // member -> IX at the peak, b/s
	toNw      float64 // of peakOut, what goes to Northwind (route-server routes)
	bilateral bool    // Northwind also peers with it bilaterally over the IX
}

var ixMembers = []ixMember{
	{id: "streamco", sw: "ix-sw-1", port: 400e9, peakIn: 18e9, peakOut: 262e9},
	{id: "cdn-edge", sw: "ix-sw-1", port: 200e9, peakIn: 11e9, peakOut: 121e9, toNw: 40e9},
	{id: "socialnet", sw: "ix-sw-1", port: 100e9, peakIn: 9e9, peakOut: 58e9, toNw: 22e9},
	{id: "hosting-one", sw: "ix-sw-1", port: 40e9, peakIn: 9e9, peakOut: 16e9, toNw: 5e9},
	{id: "uni-net", sw: "ix-sw-1", port: 10e9, peakIn: 4.5e9, peakOut: 3.5e9, toNw: 1e9},
	{id: "metro-isp", sw: "ix-sw-2", port: 100e9, peakIn: 106e9, peakOut: 9e9, toNw: 1.5e9, bilateral: true},
	{id: "mobile-one", sw: "ix-sw-2", port: 100e9, peakIn: 55e9, peakOut: 8e9, toNw: 2e9, bilateral: true},
	{id: "gamehost", sw: "ix-sw-2", port: 20e9, peakIn: 3e9, peakOut: 9e9, toNw: 4e9},
	{id: "anycast-dns", sw: "ix-sw-2", port: 10e9, peakIn: 1.1e9, peakOut: 1.2e9, toNw: 0.3e9},
	{id: "cloudnine", sw: "ix-sw-2", port: 100e9, peakIn: 12e9, peakOut: 52e9},
}

// A residential day, hour by hour (0 = midnight), as a fraction of the peak.
var ixResidentialDay = []float64{
	0.80, 0.62, 0.47, 0.37, 0.32, 0.30, 0.33, 0.40, 0.48, 0.55, 0.60, 0.63,
	0.66, 0.67, 0.68, 0.70, 0.73, 0.77, 0.82, 0.89, 0.96, 1.00, 0.97, 0.90,
}

// ixInterpDay reads a 24-entry day profile at a fractional hour.
func ixInterpDay(profile []float64, h float64) float64 {
	i := int(math.Floor(h)) % 24
	f := h - math.Floor(h)
	return profile[i]*(1-f) + profile[(i+1)%24]*f
}

// The fault windows, as minutes of the hour.
const (
	ixPortDownFrom, ixPortDownTo = 12.0, 17.0 // GAMEHOST's port
	ixLeakFrom                   = 28.0       // the leak reaches Northwind
	ixTripAt                     = 28.4       // max-prefix tears the sessions down
	ixSessionsBack               = 34.0       // the sessions re-establish
	ixTableLoad                  = 0.5        // minutes to receive the full table again
)

const ixPortDownMember = "gamehost"

// Route-server sessions: Northwind's limit on what it accepts, what it
// receives normally, and what it advertises (its customers' prefixes).
const (
	ixMaxPrefix    = 200e3
	ixRsPrefixes   = 112e3
	ixLeakPrefixes = ixMaxPrefix + 1e3 // reached as the sessions trip
	ixAdvertised   = 1850
)

func simulateIX(p *perlin.Perlin, step int, now time.Time) {
	m := float64(now.UnixMilli()%time.Hour.Milliseconds()) / 60000
	day := ixInterpDay(ixResidentialDay, 24*m/60)
	portDown := m >= ixPortDownFrom && m < ixPortDownTo
	rsDown := m >= ixTripAt && m < ixSessionsBack
	// While the sessions come back, the routes (and the traffic) return
	// with the table.
	rsShare := 1.0
	if rsDown {
		rsShare = 0
	} else if m >= ixSessionsBack && m < ixSessionsBack+ixTableLoad {
		rsShare = (m - ixSessionsBack) / ixTableLoad
	}

	set := func(link, dir string, v float64) { wmIxLinkBps.WithLabelValues(link, dir).Set(v) }
	noise := func(seed float64) float64 { return 1 + 0.1*p.Noise2D(float64(step)/60, seed) }

	// Northwind's traffic over the IX, to transit and over each PNI. "in" is
	// what Northwind receives, "out" what it sends (about 15 % of in).
	ixIn, ixOut := 0.0, 0.0
	transitIn, transitOut := 72e9*day*noise(1700), 13e9*day*noise(1701)
	swOut := map[string]float64{"ix-sw-1": 0, "ix-sw-2": 0}

	for mi, mb := range ixMembers {
		link := mb.sw + "<->" + mb.id
		seed := float64(mi)*11 + 1800
		burst := 1.0
		if inWindow(now.Add(-time.Duration(mi)*67*time.Second), 12*time.Minute, 40*time.Second) {
			burst = 1.25
		}
		in := mb.peakIn * day * noise(seed) * burst
		out := mb.peakOut * day * noise(seed+1) * burst
		toNw := mb.toNw * day * noise(seed+2) * burst
		fromNw := 0.15 * toNw
		down := portDown && mb.id == ixPortDownMember
		if !mb.bilateral {
			// Without the route servers, Northwind and this member have no
			// routes to each other over the IX: their traffic takes transit.
			moved := toNw * (1 - rsShare)
			out -= moved
			transitIn += moved
			in -= fromNw * (1 - rsShare)
			transitOut += fromNw * (1 - rsShare)
			toNw *= rsShare
			fromNw *= rsShare
		}
		if down {
			transitIn += toNw
			transitOut += fromNw
			in, out, toNw, fromNw = 0, 0, 0, 0
		}
		ixIn += toNw
		ixOut += fromNw
		up := 1.0
		if down {
			up = 0
		}
		wmIxLinkUp.WithLabelValues(link).Set(up)
		// A port carries at most about 98.5 % of its rate; past that the
		// switch drops what it can't send (1,000-byte packets on average).
		carried := math.Min(in, 0.985*mb.port*(1+0.003*p.Noise1D(float64(step)/6+seed)))
		discards := math.Max(0, in-carried) / 8000
		if carried > 0.9*mb.port {
			discards += 300 * (carried/mb.port - 0.9) / 0.1 * math.Abs(p.Noise1D(float64(step)/9+seed))
		}
		out = math.Min(out, 0.985*mb.port)
		set(link, "a-z", carried)
		set(link, "z-a", out)
		wmIxLinkDiscardsPps.WithLabelValues(link, "a-z").Set(discards)
		wmIxLinkDiscardsPps.WithLabelValues(link, "z-a").Set(0)
		swOut[mb.sw] += out
	}

	// Northwind's two IX ports share its IX traffic, 55/45.
	ports := []struct {
		link, br, sw string
		share        float64
	}{
		{"nw-br1<->ix-sw-1", "nw-br1", "ix-sw-1", 0.55},
		{"nw-br2<->ix-sw-2", "nw-br2", "ix-sw-2", 0.45},
	}
	brIn := map[string]float64{}
	brOut := map[string]float64{}
	for pi, pt := range ports {
		in := ixIn * pt.share * (1 + 0.03*p.Noise1D(float64(step)/20+float64(pi)))
		out := ixOut * pt.share
		wmIxLinkUp.WithLabelValues(pt.link).Set(1)
		set(pt.link, "a-z", out)
		set(pt.link, "z-a", in)
		wmIxLinkDiscardsPps.WithLabelValues(pt.link, "a-z").Set(0)
		wmIxLinkDiscardsPps.WithLabelValues(pt.link, "z-a").Set(0)
		brIn[pt.br] += in
		brOut[pt.br] += out
		swOut[pt.sw] += out
	}

	// The fabric: about 40 % of what each switch's members send crosses to
	// the other switch.
	wmIxLinkUp.WithLabelValues("ix-sw-1<->ix-sw-2").Set(1)
	set("ix-sw-1<->ix-sw-2", "a-z", 0.4*swOut["ix-sw-1"])
	set("ix-sw-1<->ix-sw-2", "z-a", 0.4*swOut["ix-sw-2"])

	// The route servers' own ports carry BGP updates: a trickle, and a burst
	// while the leak propagates.
	for ri, rs := range []struct{ link, sw string }{{"ix-sw-1<->rs1", "ix-sw-1"}, {"ix-sw-2<->rs2", "ix-sw-2"}} {
		updates := 180e3 * (1 + 0.4*math.Abs(p.Noise1D(float64(step)/15+float64(ri)+40)))
		if m >= ixLeakFrom && m < ixLeakFrom+2 {
			updates = 38e6 * (1 + 0.2*p.Noise1D(float64(step)/4+float64(ri)))
		}
		wmIxLinkUp.WithLabelValues(rs.link).Set(1)
		set(rs.link, "a-z", updates*0.4)
		set(rs.link, "z-a", updates)
	}

	// PNIs: STREAMCO over two 100G links that share the load, CLOUDNINE
	// over one.
	streamco := 122e9 * day * noise(1750)
	for i, l := range []string{"nw-br1<->streamco/1", "nw-br1<->streamco/2"} {
		in := streamco / 2 * (1 + 0.02*p.Noise1D(float64(step)/10+float64(i)+60))
		wmIxLinkUp.WithLabelValues(l).Set(1)
		set(l, "a-z", 0.04*in)
		set(l, "z-a", in)
		brIn["nw-br1"] += in
		brOut["nw-br1"] += 0.04 * in
	}
	cloud := 46e9 * day * noise(1751)
	wmIxLinkUp.WithLabelValues("nw-br2<->cloudnine").Set(1)
	set("nw-br2<->cloudnine", "a-z", 0.2*cloud)
	set("nw-br2<->cloudnine", "z-a", cloud)
	brIn["nw-br2"] += cloud
	brOut["nw-br2"] += 0.2 * cloud

	// Transit: TRANSIT-A on NW-BR1 takes 55 %, TRANSIT-B on NW-BR2 45 %.
	for _, t := range []struct {
		link, br string
		share    float64
	}{{"nw-br1<->transit-a", "nw-br1", 0.55}, {"nw-br2<->transit-b", "nw-br2", 0.45}} {
		in := math.Min(transitIn*t.share, 0.985*100e9)
		out := transitOut * t.share
		wmIxLinkUp.WithLabelValues(t.link).Set(1)
		set(t.link, "a-z", out)
		set(t.link, "z-a", in)
		brIn[t.br] += in
		brOut[t.br] += out
	}

	// Northwind's core: everything each border router receives goes to the
	// core, and the core sends it what goes out.
	for _, br := range []string{"nw-br1", "nw-br2"} {
		link := "nw-core<->" + br
		wmIxLinkUp.WithLabelValues(link).Set(1)
		set(link, "a-z", brOut[br])
		set(link, "z-a", brIn[br])
	}

	// The route-server sessions.
	received := ixRsPrefixes
	if m >= ixLeakFrom && m < ixTripAt {
		received += (ixLeakPrefixes - ixRsPrefixes) * (m - ixLeakFrom) / (ixTripAt - ixLeakFrom)
	}
	for si, s := range []string{"nw-br1<->rs1", "nw-br1<->rs2", "nw-br2<->rs1", "nw-br2<->rs2"} {
		wobble := 1 + 0.003*math.Sin(2*math.Pi*float64(step)/150+float64(si))
		state, up := bgpEstablished, 1.0
		recv, adv := received*wobble*rsShare, float64(ixAdvertised)
		if rsDown {
			// Torn down by max-prefix: idle until the restart timer runs out.
			state, up, recv, adv = bgpIdle, 0, 0, 0
		}
		wmIxBgpUp.WithLabelValues(s).Set(up)
		wmIxBgpState.WithLabelValues(s).Set(state)
		wmIxBgpPrefixes.WithLabelValues(s, "received").Set(math.Round(recv))
		wmIxBgpPrefixes.WithLabelValues(s, "advertised").Set(adv)
	}
}
