package main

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

import (
	"math"
	"strings"
	"time"

	"github.com/aquilax/go-perlin"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var (
	wmMplsLinkBps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_mpls_link_bps",
		Help: "Simulated MPLS core link throughput in bits per second (direction a-z or z-a).",
	}, []string{"link", "direction"})
	wmMplsLinkUp = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_mpls_link_up",
		Help: "Simulated MPLS link operational status (1 = up, 0 = down).",
	}, []string{"link"})
	wmMplsLinkDiscardsPps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_mpls_link_discards_pps",
		Help: "Simulated output discards on the sending end of a core or PE link, in packets per second.",
	}, []string{"link", "direction"})
	wmMplsLinkLsps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_mpls_link_lsps",
		Help: "Simulated number of RSVP-TE LSPs carrying traffic over a core or PE link in this direction (fast-reroute bypasses included).",
	}, []string{"link", "direction"})
	wmMplsLspBps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_mpls_lsp_bps",
		Help: "Simulated traffic carried by an RSVP-TE LSP (path primary or backup), in bits per second.",
	}, []string{"lsp", "path"})
	wmMplsDeviceUp = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_mpls_device_up",
		Help: "Simulated MPLS router status (1 = up, 0 = down).",
	}, []string{"device"})
)

// The links, A first, and their capacity.
var mplsLinks = []struct {
	name     string
	capacity float64
}{
	// Core.
	{"p-nyc<->p-chi", 100e9},
	{"p-nyc<->p-atl", 100e9},
	{"p-chi<->p-dal", 100e9},
	{"p-atl<->p-dal/1", 100e9},
	{"p-atl<->p-dal/2", 100e9},
	// PE uplinks: PE-NYC and PE-DAL are dual-homed.
	{"pe-nyc<->p-nyc", 100e9},
	{"pe-nyc<->p-atl", 100e9},
	{"pe-chi<->p-chi", 100e9},
	{"pe-dal<->p-chi", 100e9},
	{"pe-dal<->p-dal", 100e9},
	{"pe-mia<->p-atl", 100e9},
	// Customer access.
	{"acme-hq<->pe-nyc", 100e9},
	{"globex-ny<->pe-nyc", 40e9},
	{"globex-chi<->pe-chi", 40e9},
	{"acme-dc<->pe-dal", 100e9},
	{"initech-dal<->pe-dal", 40e9},
	{"initech-mia<->pe-mia", 40e9},
}

var mplsDevices = []string{
	"P-NYC", "P-CHI", "P-ATL", "P-DAL",
	"PE-NYC", "PE-CHI", "PE-DAL", "PE-MIA",
	"ACME-HQ", "ACME-DC", "GLOBEX-NY", "GLOBEX-CHI", "INITECH-MIA", "INITECH-DAL",
}

// One flow: a node path for its primary and its backup, its peak rate, and
// whether it follows the business or the residential day. An RSVP flow is an
// LSP named after its VPN and direction; an LDP flow follows the IGP. "p-atl
// ~ p-dal" in a path means the two parallel links, shared equally.
type mplsFlow struct {
	lsp      string // "" for LDP
	primary  []string
	backup   []string
	bypass   []string // primary path with the fast-reroute detour, during the first minute of the cut
	peak     float64
	business bool
}

var mplsFlows = []mplsFlow{
	// ACME: HQ in New York, data centre in Dallas (replication, business day).
	{lsp: "acme:nyc->dal", peak: 22e9, business: true,
		primary: []string{"acme-hq", "pe-nyc", "p-nyc", "p-chi", "pe-dal", "acme-dc"},
		bypass:  []string{"acme-hq", "pe-nyc", "p-nyc", "p-atl", "p-dal", "p-chi", "pe-dal", "acme-dc"},
		backup:  []string{"acme-hq", "pe-nyc", "p-atl", "p-dal", "pe-dal", "acme-dc"}},
	{lsp: "acme:dal->nyc", peak: 11e9, business: true,
		primary: []string{"acme-dc", "pe-dal", "p-chi", "p-nyc", "pe-nyc", "acme-hq"},
		bypass:  []string{"acme-dc", "pe-dal", "p-chi", "p-dal", "p-atl", "p-nyc", "pe-nyc", "acme-hq"},
		backup:  []string{"acme-dc", "pe-dal", "p-dal", "p-atl", "pe-nyc", "acme-hq"}},
	// GLOBEX: New York and Chicago offices.
	{lsp: "globex:ny->chi", peak: 14e9, business: true,
		primary: []string{"globex-ny", "pe-nyc", "p-nyc", "p-chi", "pe-chi", "globex-chi"},
		bypass:  []string{"globex-ny", "pe-nyc", "p-nyc", "p-atl", "p-dal", "p-chi", "pe-chi", "globex-chi"},
		backup:  []string{"globex-ny", "pe-nyc", "p-atl", "p-dal", "p-chi", "pe-chi", "globex-chi"}},
	{lsp: "globex:chi->ny", peak: 12e9, business: true,
		primary: []string{"globex-chi", "pe-chi", "p-chi", "p-nyc", "pe-nyc", "globex-ny"},
		bypass:  []string{"globex-chi", "pe-chi", "p-chi", "p-dal", "p-atl", "p-nyc", "pe-nyc", "globex-ny"},
		backup:  []string{"globex-chi", "pe-chi", "p-chi", "p-dal", "p-atl", "pe-nyc", "globex-ny"}},
	// INITECH: Miami plant and Dallas office. Its primary avoids the cut.
	{lsp: "initech:mia->dal", peak: 9e9, business: true,
		primary: []string{"initech-mia", "pe-mia", "p-atl", "p-dal", "pe-dal", "initech-dal"},
		backup:  []string{"initech-mia", "pe-mia", "p-atl", "p-nyc", "p-chi", "pe-dal", "initech-dal"}},
	{lsp: "initech:dal->mia", peak: 12e9, business: true,
		primary: []string{"initech-dal", "pe-dal", "p-dal", "p-atl", "pe-mia", "initech-mia"},
		backup:  []string{"initech-dal", "pe-dal", "p-chi", "p-nyc", "p-atl", "pe-mia", "initech-mia"}},
	// The rest of the network: LDP between the P routers, residential day.
	{peak: 31e9, primary: []string{"p-nyc", "p-chi"}, backup: []string{"p-nyc", "p-atl", "p-dal", "p-chi"}},
	{peak: 27e9, primary: []string{"p-chi", "p-nyc"}, backup: []string{"p-chi", "p-dal", "p-atl", "p-nyc"}},
	{peak: 21e9, primary: []string{"p-nyc", "p-atl"}, backup: []string{"p-nyc", "p-atl"}},
	{peak: 18e9, primary: []string{"p-atl", "p-nyc"}, backup: []string{"p-atl", "p-nyc"}},
	{peak: 38e9, primary: []string{"p-chi", "p-dal"}, backup: []string{"p-chi", "p-dal"}},
	{peak: 33e9, primary: []string{"p-dal", "p-chi"}, backup: []string{"p-dal", "p-chi"}},
	{peak: 74e9, primary: []string{"p-atl", "p-dal"}, backup: []string{"p-atl", "p-dal"}},
	{peak: 70e9, primary: []string{"p-dal", "p-atl"}, backup: []string{"p-dal", "p-atl"}},
	{peak: 14e9, primary: []string{"p-nyc", "p-chi", "p-dal"}, backup: []string{"p-nyc", "p-atl", "p-dal"}},
	{peak: 12e9, primary: []string{"p-dal", "p-chi", "p-nyc"}, backup: []string{"p-dal", "p-atl", "p-nyc"}},
}

// A business day and a residential day, hour by hour (0 = midnight), as a
// fraction of the peak.
var mplsBusinessDay = []float64{
	0.12, 0.10, 0.10, 0.10, 0.10, 0.12, 0.18, 0.35, 0.65, 0.88, 0.97, 1.00,
	0.85, 0.92, 1.00, 0.97, 0.90, 0.70, 0.45, 0.30, 0.22, 0.18, 0.15, 0.13,
}

var mplsResidentialDay = []float64{
	0.80, 0.62, 0.47, 0.37, 0.32, 0.30, 0.33, 0.40, 0.48, 0.55, 0.60, 0.63,
	0.66, 0.67, 0.68, 0.70, 0.73, 0.77, 0.82, 0.89, 0.96, 1.00, 0.97, 0.90,
}

// The fault windows, as minutes of the hour.
const (
	mplsCutFrom, mplsCutTo     = 30.0, 37.0
	mplsFrrFor                 = 1.0 // minutes on the bypass before the head-end switches
	mplsPeDownFrom, mplsPeDown = 42.0, 46.0
	mplsSurgeFrom, mplsSurgeTo = 49.0, 57.0
)

const mplsCutLink = "p-nyc<->p-chi"
const mplsDownPe = "pe-mia"

func simulateMPLS(p *perlin.Perlin, step int, now time.Time) {
	m := float64(now.UnixMilli()%time.Hour.Milliseconds()) / 60000
	h := 24 * m / 60
	business := mplsInterpDay(mplsBusinessDay, h)
	residential := mplsInterpDay(mplsResidentialDay, h)
	cut := m >= mplsCutFrom && m < mplsCutTo
	frr := cut && m < mplsCutFrom+mplsFrrFor
	peDown := m >= mplsPeDownFrom && m < mplsPeDown

	// Per link name and direction: bits per second and LSPs.
	load := map[string]map[string]float64{}
	lsps := map[string]map[string]float64{}
	for _, l := range mplsLinks {
		load[l.name] = map[string]float64{"a-z": 0, "z-a": 0}
		lsps[l.name] = map[string]float64{"a-z": 0, "z-a": 0}
	}
	// addHop puts rate on the link between two adjacent nodes, in the
	// direction from -> to, splitting over parallel links.
	addHop := func(from, to string, rate float64, lsp bool) {
		for _, suffix := range []string{"", "/1", "/2"} {
			for _, dir := range []struct{ name, d string }{{from + "<->" + to + suffix, "a-z"}, {to + "<->" + from + suffix, "z-a"}} {
				if _, ok := load[dir.name]; ok {
					share := 1.0
					if suffix != "" {
						share = 0.5
					}
					load[dir.name][dir.d] += rate * share
					if lsp {
						lsps[dir.name][dir.d]++
					}
				}
			}
		}
	}

	for fi, f := range mplsFlows {
		day := residential
		if f.business {
			day = business
		}
		rate := f.peak * day * (1 + 0.1*p.Noise2D(float64(step)/60, float64(fi)+1300))
		// A short burst every 13 minutes, staggered per flow.
		if inWindow(now.Add(-time.Duration(fi)*71*time.Second), 13*time.Minute, 45*time.Second) {
			rate *= 1.3
		}
		path := f.primary
		onBackup := false
		if cut && mplsPathUses(f.primary, mplsCutLink) {
			if frr && f.bypass != nil {
				path = f.bypass
			} else {
				path = f.backup
				onBackup = true
			}
		}
		if peDown && mplsPathHas(path, mplsDownPe) {
			// The head end or tail end is gone: nothing gets through.
			rate = 0
		}
		if f.lsp != "" {
			primaryBps, backupBps := rate, 0.0
			if onBackup {
				primaryBps, backupBps = 0, rate
			}
			wmMplsLspBps.WithLabelValues(f.lsp, "primary").Set(primaryBps)
			wmMplsLspBps.WithLabelValues(f.lsp, "backup").Set(backupBps)
		}
		if rate == 0 {
			continue
		}
		for i := 0; i+1 < len(path); i++ {
			// Only the core hops count LSPs; the CE access links carry
			// plain IP.
			addHop(path[i], path[i+1], rate, f.lsp != "" && i > 0 && i+2 < len(path))
		}
	}

	// The CDN surge from Chicago to Dallas, on top of the evening peak.
	if m >= mplsSurgeFrom && m < mplsSurgeTo {
		shape := math.Min(1, math.Min((m-mplsSurgeFrom)/1.5, (mplsSurgeTo-m)/1.5))
		addHop("p-chi", "p-dal", 52e9*shape, false)
	}

	for li, l := range mplsLinks {
		a, z, _ := strings.Cut(strings.SplitN(l.name, "/", 2)[0], "<->")
		up := 1.0
		if (cut && l.name == mplsCutLink) || (peDown && (a == mplsDownPe || z == mplsDownPe)) {
			up = 0
		}
		wmMplsLinkUp.WithLabelValues(l.name).Set(up)
		for di, dir := range []string{"a-z", "z-a"} {
			// Routing protocols, BFD and OAM keep a few Mb/s on every link.
			offered := load[l.name][dir] + 3e6*(1+0.3*p.Noise1D(float64(step)/12+float64(li*2+di)+70))
			if up == 0 {
				offered = 0
			}
			// A link carries at most about 98.5 % of its rate; the rest of
			// what is offered is dropped at the sending end (1,250-byte
			// packets on average).
			carried := math.Min(offered, 0.985*l.capacity*(1+0.004*p.Noise1D(float64(step)/6+float64(li*2+di))))
			discards := math.Max(0, offered-carried) / (1250 * 8)
			if carried > 0.9*l.capacity {
				discards += 400 * (carried/l.capacity - 0.9) / 0.1 * math.Abs(p.Noise1D(float64(step)/9+float64(li)))
			}
			wmMplsLinkBps.WithLabelValues(l.name, dir).Set(carried)
			// Discards and LSPs on the core and PE links only, where the map
			// shows them; the CE access links carry plain IP.
			if strings.HasPrefix(a, "p-") || strings.HasPrefix(a, "pe-") {
				wmMplsLinkDiscardsPps.WithLabelValues(l.name, dir).Set(discards)
				wmMplsLinkLsps.WithLabelValues(l.name, dir).Set(lsps[l.name][dir])
			}
		}
	}

	for _, d := range mplsDevices {
		up := 1.0
		if peDown && strings.EqualFold(d, mplsDownPe) {
			up = 0
		}
		wmMplsDeviceUp.WithLabelValues(d).Set(up)
	}
}

// mplsInterpDay reads a 24-entry day profile at a fractional hour.
func mplsInterpDay(profile []float64, h float64) float64 {
	i := int(math.Floor(h)) % 24
	f := h - math.Floor(h)
	return profile[i]*(1-f) + profile[(i+1)%24]*f
}

// mplsPathUses reports whether a node path crosses the link a<->z, either way.
func mplsPathUses(path []string, link string) bool {
	a, z, _ := strings.Cut(link, "<->")
	for i := 0; i+1 < len(path); i++ {
		if (path[i] == a && path[i+1] == z) || (path[i] == z && path[i+1] == a) {
			return true
		}
	}
	return false
}

func mplsPathHas(path []string, node string) bool {
	for _, n := range path {
		if n == node {
			return true
		}
	}
	return false
}
