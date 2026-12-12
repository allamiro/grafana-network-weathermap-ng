package main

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
// day (diurnal, in main.go) with Perlin noise and a 40-second microburst every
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

import (
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/aquilax/go-perlin"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var (
	wmLsLinkBps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ls_link_bps",
		Help: "Simulated leaf-spine link throughput in bits per second; direction tx = A to Z, rx = Z to A (a LACP bundle: the sum of its members).",
	}, []string{"link", "device", "peer", "interface", "direction"})
	wmLsLinkStatus = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ls_link_status",
		Help: "Simulated leaf-spine link operational status (1 = up, 0 = down; a LACP bundle is up while any member is).",
	}, []string{"link"})
	wmLsLinkErrors = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ls_link_errors",
		Help: "Simulated leaf-spine input (CRC) errors per second, both ends of the link together.",
	}, []string{"link"})
	wmLsLinkDiscards = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ls_link_discards",
		Help: "Simulated output discards per second on the border leaves' transit links; direction tx = at A (egress), rx = at Z.",
	}, []string{"link", "direction"})
	wmLsLagCapacityBps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ls_lag_capacity_bps",
		Help: "Simulated LACP bundle capacity: live members times the member speed, in bits per second.",
	}, []string{"link"})
	wmLsLagMembersUp = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ls_lag_members_up",
		Help: "Simulated number of LACP bundle members up (collecting and distributing).",
	}, []string{"link"})
	wmLsLagStatus = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ls_lag_status",
		Help: "Simulated LACP bundle status as the share of its members up (1 = all up, 0.75 = 3 of 4, 0 = down), for the demo's degraded link status (#557).",
	}, []string{"link"})
	wmLsLagMemberBps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ls_lag_member_bps",
		Help: "Simulated LACP member throughput in bits per second; member = A's interface, direction tx = A to Z, rx = Z to A.",
	}, []string{"link", "member", "direction"})
	wmLsDeviceStatus = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ls_device_status",
		Help: "Simulated leaf-spine device status (1 = up, 0 = down).",
	}, []string{"device"})
	wmLsBgpPeersUp = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_ls_bgp_peers_up",
		Help: "Simulated established fabric eBGP sessions per switch (on a leaf: its ECMP uplinks).",
	}, []string{"device"})
)

const lsUplinkSpeed = 400e9
const lsMemberSpeed = 100e9

var lsSpines = []string{"SPINE-1", "SPINE-2", "SPINE-3", "SPINE-4"}

// A leaf: its uplink utilisation per 400G uplink with all four spines up
// (upstream and downstream), the spine-facing port it lands on
// (Ethernet1/<port> on every spine), and its offset in the burst cycle, in
// steps of 83 seconds, so the leaves' microbursts don't line up.
type lsLeaf struct {
	name       string
	up, down   float64
	spinePort  int
	burstPhase int
}

var lsLeaves = []lsLeaf{
	{"LEAF-1", 0.24, 0.30, 1, 0},
	{"LEAF-2", 0.22, 0.28, 2, 1},
	// The storage pair: replication and backups, heavier upstream.
	{"LEAF-3", 0.34, 0.26, 3, 2},
	{"LEAF-4", 0.31, 0.25, 4, 3},
	{"LEAF-5", 0.18, 0.21, 5, 4},
	{"LEAF-6", 0.20, 0.19, 6, 5},
	// The border pair: north-south traffic, heavier downstream (servers to the
	// internet and the firewalls).
	{"BORDER-1", 0.15, 0.21, 7, 6},
	{"BORDER-2", 0.14, 0.19, 8, 7},
}

// The rest of the fabric: MLAG peer links, the firewall bundles and the
// transit links. base is the utilisation in each direction.
type lsEdge struct {
	a, aIf, z, zIf string
	capacity       float64
	tx, rx         float64
	members        []string // LACP members on A, for a bundle with per-member counters
}

var lsEdges = []lsEdge{
	{"LEAF-1", "Port-Channel1", "LEAF-2", "Port-Channel1", 2 * lsMemberSpeed, 0.05, 0.04, nil},
	{"LEAF-3", "Port-Channel1", "LEAF-4", "Port-Channel1", 2 * lsMemberSpeed, 0.07, 0.06, nil},
	{"LEAF-5", "Port-Channel1", "LEAF-6", "Port-Channel1", 2 * lsMemberSpeed, 0.03, 0.04, nil},
	{"BORDER-1", "Port-Channel1", "BORDER-2", "Port-Channel1", 2 * lsMemberSpeed, 0.06, 0.05, nil},
	{"BORDER-1", "Port-Channel10", "FW-1", "ae1", 4 * lsMemberSpeed, 0.42, 0.40,
		[]string{"Ethernet1/41", "Ethernet1/42", "Ethernet1/43", "Ethernet1/44"}},
	{"BORDER-2", "Port-Channel10", "FW-2", "ae1", 4 * lsMemberSpeed, 0.50, 0.48,
		[]string{"Ethernet1/41", "Ethernet1/42", "Ethernet1/43", "Ethernet1/44"}},
	{"BORDER-1", "Ethernet1/45", "INTERNET", "ISP-A", 100e9, 0.48, 0.36, nil},
	{"BORDER-2", "Ethernet1/45", "INTERNET", "ISP-B", 100e9, 0.40, 0.33, nil},
}

func lsID(device string) string { return strings.ToLower(device) }

// lsEdgeLoad is the traffic an edge link is offered in each direction, before
// any fault: its base utilisation through the day, with Perlin noise. The
// firewall bundles carry mostly east-west inspection between tenants, which
// follows the day much less than the transit links do.
func lsEdgeLoad(p *perlin.Perlin, e lsEdge, ei int, t, day float64) (float64, float64) {
	seed := float64(ei)*10 + 1000
	if e.members != nil {
		day = 1 + 0.3*(day-1)
	}
	tx := e.tx * e.capacity * day * (1 + 0.2*p.Noise2D(t/70, seed))
	rx := e.rx * e.capacity * day * (1 + 0.2*p.Noise2D(t/70, seed+1))
	return tx, rx
}

const lsPeriod = time.Hour

// The LACP member down: minutes 5 to 13.
const lsLagLink = "border-2<->fw-2"
const lsLagMember = "Ethernet1/43"
const lsLagStart, lsLagEnd = 5 * time.Minute, 13 * time.Minute

// The spine reload: minutes 17 to 23.
const lsSpineDown = "SPINE-3"
const lsSpineStart, lsSpineEnd = 17 * time.Minute, 23 * time.Minute

// The flapping uplink: minutes 28 to 36, down for the first 45 s of every 2 minutes.
const lsFlapLeaf, lsFlapSpine = "LEAF-4", "SPINE-2"
const lsFlapStart, lsFlapEnd = 28 * time.Minute, 36 * time.Minute
const lsFlapCycle, lsFlapDown = 2 * time.Minute, 45 * time.Second

// The congested transit link: minutes 42 to 54.
const lsCongestLink = "border-1<->internet"
const lsCongestStart, lsCongestEnd = 42 * time.Minute, 54 * time.Minute

// How much a link can carry before it drops: the rest is discarded.
const lsMaxUtil = 0.985

func simulateLeafSpine(p *perlin.Perlin, step int, now time.Time) {
	phase := time.Duration(now.UnixMilli()%lsPeriod.Milliseconds()) * time.Millisecond
	in := func(start, end time.Duration) bool { return phase >= start && phase < end }
	day := diurnal(now)
	t := float64(step)

	spineUp := map[string]bool{}
	for _, s := range lsSpines {
		spineUp[s] = !(s == lsSpineDown && in(lsSpineStart, lsSpineEnd))
	}
	flapDown := in(lsFlapStart, lsFlapEnd) && (phase-lsFlapStart)%lsFlapCycle < lsFlapDown

	// The backup job offers up to 80G from LEAF-3 through the fabric to
	// BORDER-1 and out of its transit link, ramping up over 2 minutes. TCP
	// fills whatever the transit link has left, and the fabric carries only
	// what the transit link does.
	offered := 0.0
	if in(lsCongestStart, lsCongestEnd) {
		offered = 80e9 * math.Min(1, float64(phase-lsCongestStart)/float64(2*time.Minute))
	}
	backup := 0.0
	for ei, e := range lsEdges {
		if lsID(e.a)+"<->"+lsID(e.z) == lsCongestLink {
			tx, _ := lsEdgeLoad(p, e, ei, t, day)
			backup = math.Max(0, math.Min(offered, lsMaxUtil*e.capacity-tx))
		}
	}

	peersUp := map[string]float64{}
	for li, leaf := range lsLeaves {
		seed := float64(li)*10 + 900
		// A microburst: 40 s every 11 minutes, staggered per leaf.
		burst := 1.0
		if inWindow(now.Add(-time.Duration(leaf.burstPhase)*83*time.Second), 11*time.Minute, 40*time.Second) {
			burst = 1.5
		}
		upTotal := leaf.up * 4 * lsUplinkSpeed * day * burst * (1 + 0.35*p.Noise2D(t/80, seed))
		downTotal := leaf.down * 4 * lsUplinkSpeed * day * burst * (1 + 0.35*p.Noise2D(t/80, seed+1))
		switch leaf.name {
		case "LEAF-3":
			upTotal += backup
		case "BORDER-1":
			downTotal += backup
		}

		// The live uplinks and their ECMP hash weights.
		type uplink struct {
			spine   string
			up      bool
			wUp     float64
			wDown   float64
			link    string
			leafIf  string
			spineIf string
		}
		ups := make([]uplink, len(lsSpines))
		sumUp, sumDown := 0.0, 0.0
		for si, s := range lsSpines {
			u := uplink{
				spine:   s,
				up:      spineUp[s],
				link:    lsID(leaf.name) + "<->" + lsID(s),
				leafIf:  "Ethernet1/" + strconv.Itoa(49+si),
				spineIf: "Ethernet1/" + strconv.Itoa(leaf.spinePort),
			}
			if leaf.name == lsFlapLeaf && s == lsFlapSpine && flapDown {
				u.up = false
			}
			if u.up {
				u.wUp = 1 + 0.06*p.Noise2D(t/25, seed+float64(si)+2)
				u.wDown = 1 + 0.06*p.Noise2D(t/25, seed+float64(si)+6)
				sumUp += u.wUp
				sumDown += u.wDown
				peersUp[leaf.name]++
				peersUp[s]++
			}
			ups[si] = u
		}

		for _, u := range ups {
			tx, rx, status := 0.0, 0.0, 0.0
			if u.up {
				status = 1
				tx = math.Min(upTotal*u.wUp/sumUp, lsMaxUtil*lsUplinkSpeed)
				rx = math.Min(downTotal*u.wDown/sumDown, lsMaxUtil*lsUplinkSpeed)
			}
			errs := 0.0
			if leaf.name == lsFlapLeaf && u.spine == lsFlapSpine && in(lsFlapStart, lsFlapEnd) && u.up {
				// The failing optic corrupts frames while the link is up.
				errs = 120 + 260*math.Abs(p.Noise2D(t/6, seed+20))
			}
			wmLsLinkStatus.WithLabelValues(u.link).Set(status)
			wmLsLinkBps.WithLabelValues(u.link, leaf.name, u.spine, u.leafIf, "tx").Set(tx)
			wmLsLinkBps.WithLabelValues(u.link, leaf.name, u.spine, u.leafIf, "rx").Set(rx)
			wmLsLinkErrors.WithLabelValues(u.link).Set(errs)
		}
	}

	for ei, e := range lsEdges {
		seed := float64(ei)*10 + 1000
		link := lsID(e.a) + "<->" + lsID(e.z)
		tx, rx := lsEdgeLoad(p, e, ei, t, day)
		if link == lsCongestLink && backup > 0 {
			// TCP saws between about 95.5 and 98.5% of the line rate.
			tx = math.Min(tx+backup, (lsMaxUtil-0.03*math.Abs(p.Noise2D(t/4, seed+5)))*e.capacity)
		}
		tx = math.Min(tx, lsMaxUtil*e.capacity)
		rx = math.Min(rx, lsMaxUtil*e.capacity)
		if strings.HasSuffix(link, "<->internet") {
			// Output discards: the egress queue starts dropping in bursts above
			// about 93% and drops up to ~150k packets a second at line rate.
			discards := func(bps, s float64) float64 {
				over := (bps/e.capacity - 0.93) / (lsMaxUtil - 0.93)
				return math.Max(0, over) * 150e3 * (1 + 0.3*p.Noise2D(t/5, s))
			}
			wmLsLinkDiscards.WithLabelValues(link, "tx").Set(discards(tx, seed+3))
			wmLsLinkDiscards.WithLabelValues(link, "rx").Set(discards(rx, seed+4))
		}

		if e.members != nil {
			// LACP hashes each flow onto one live member, with a few percent of
			// imbalance; a member that is down carries nothing.
			live := 0
			wTx := make([]float64, len(e.members))
			wRx := make([]float64, len(e.members))
			sumTx, sumRx := 0.0, 0.0
			for mi, m := range e.members {
				if link == lsLagLink && m == lsLagMember && in(lsLagStart, lsLagEnd) {
					continue
				}
				live++
				wTx[mi] = 1 + 0.08*p.Noise2D(t/30, seed+float64(mi)+2)
				wRx[mi] = 1 + 0.08*p.Noise2D(t/30, seed+float64(mi)+7)
				sumTx += wTx[mi]
				sumRx += wRx[mi]
			}
			capacity := float64(live) * lsMemberSpeed
			tx = math.Min(tx, lsMaxUtil*capacity)
			rx = math.Min(rx, lsMaxUtil*capacity)
			for mi, m := range e.members {
				mTx, mRx := 0.0, 0.0
				if wTx[mi] > 0 {
					mTx = tx * wTx[mi] / sumTx
					mRx = rx * wRx[mi] / sumRx
				}
				wmLsLagMemberBps.WithLabelValues(link, m, "tx").Set(mTx)
				wmLsLagMemberBps.WithLabelValues(link, m, "rx").Set(mRx)
			}
			wmLsLagCapacityBps.WithLabelValues(link).Set(capacity)
			wmLsLagMembersUp.WithLabelValues(link).Set(float64(live))
			wmLsLagStatus.WithLabelValues(link).Set(float64(live) / float64(len(e.members)))
		}

		wmLsLinkStatus.WithLabelValues(link).Set(1)
		wmLsLinkBps.WithLabelValues(link, e.a, e.z, e.aIf, "tx").Set(tx)
		wmLsLinkBps.WithLabelValues(link, e.a, e.z, e.aIf, "rx").Set(rx)
		wmLsLinkErrors.WithLabelValues(link).Set(0)
	}

	devices := append(append([]string{}, lsSpines...), "FW-1", "FW-2")
	for _, leaf := range lsLeaves {
		devices = append(devices, leaf.name)
	}
	for _, d := range devices {
		status := 1.0
		if strings.HasPrefix(d, "SPINE-") && !spineUp[d] {
			status = 0
		}
		wmLsDeviceStatus.WithLabelValues(d).Set(status)
		if !strings.HasPrefix(d, "FW-") {
			wmLsBgpPeersUp.WithLabelValues(d).Set(peersUp[d])
		}
	}
}
