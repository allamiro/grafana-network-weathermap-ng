package main

import (
	_ "embed"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/aquilax/go-perlin"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
	"github.com/prometheus/client_golang/prometheus/promhttp"

	log "github.com/sirupsen/logrus"
)

const address = ":8080"
const updateDelay = 2 * time.Second
const maxBandwidth = 1000000
const constantPercentage = 0.7

// A simulated WAN link. Traffic is a diurnal sine wave (compressed so a full
// "day" passes within a dashboard hour) plus Perlin noise, scaled to the
// link's capacity. Utilization is asymmetric per direction (txBase vs rxBase).
type simLink struct {
	link      string  // link id label, e.g. "core-a<->core-b/1"
	device    string  // A-side device
	peer      string  // Z-side device
	iface     string  // physical interface label
	capacity  float64 // bits per second
	txBase    float64 // baseline utilization 0..1 for A->Z
	rxBase    float64 // baseline utilization 0..1 for Z->A
	saturates bool    // periodically pushed to ~100% (capacity planning / red scale)
	incident  bool    // traffic collapses while the flapping device is down (incident replay)
	hardDown  bool    // link is operationally down: status 0, counters frozen (rate = 0)
}

var simLinks = []simLink{
	// Parallel core links.
	{link: "core-a<->core-b/1", device: "CORE-A", peer: "CORE-B", iface: "Eth-Trunk1", capacity: 10e9, txBase: 0.45, rxBase: 0.30},
	// Failed optics: operationally down, so its counters are frozen — like a
	// real interface, rate() is exactly 0 while wm_link_status reports 0.
	{link: "core-a<->core-b/2", device: "CORE-A", peer: "CORE-B", iface: "Eth-Trunk2", capacity: 10e9, txBase: 0.25, rxBase: 0.40, hardDown: true},
	// Core to edge.
	{link: "core-a<->edge-1", device: "CORE-A", peer: "EDGE-1", iface: "HundredGigE0/0/1", capacity: 10e9, txBase: 0.35, rxBase: 0.25},
	{link: "core-b<->edge-2", device: "CORE-B", peer: "EDGE-2", iface: "HundredGigE0/0/2", capacity: 10e9, txBase: 0.30, rxBase: 0.35},
	// Edge to sites.
	{link: "edge-1<->site-atl", device: "EDGE-1", peer: "SITE-ATL", iface: "GigabitEthernet0/1", capacity: 1e9, txBase: 0.55, rxBase: 0.35, saturates: true},
	{link: "edge-1<->site-dfw", device: "EDGE-1", peer: "SITE-DFW", iface: "GigabitEthernet0/2", capacity: 1e9, txBase: 0.40, rxBase: 0.25, incident: true},
	{link: "edge-2<->site-nyc", device: "EDGE-2", peer: "SITE-NYC", iface: "GigabitEthernet0/3", capacity: 1e9, txBase: 0.50, rxBase: 0.45},
	// Internet uplink.
	{link: "core-b<->inet", device: "CORE-B", peer: "INET", iface: "HundredGigE0/0/9", capacity: 10e9, txBase: 0.20, rxBase: 0.60},
	// LAG members between the aggregation pair (parallel-links demo).
	{link: "agg-a<->agg-b/1", device: "AGG-A", peer: "AGG-B", iface: "TenGigE0/0/1", capacity: 10e9, txBase: 0.50, rxBase: 0.35},
	{link: "agg-a<->agg-b/2", device: "AGG-A", peer: "AGG-B", iface: "TenGigE0/0/2", capacity: 10e9, txBase: 0.35, rxBase: 0.45},
	{link: "agg-a<->agg-b/3", device: "AGG-A", peer: "AGG-B", iface: "TenGigE0/0/3", capacity: 10e9, txBase: 0.15, rxBase: 0.20},
	// Long-haul between datacenters (multi-hop VIA demo).
	{link: "dc-west<->dc-east", device: "DC-WEST", peer: "DC-EAST", iface: "HundredGigE0/1/0", capacity: 100e9, txBase: 0.40, rxBase: 0.30},
	// Server-room links (floor-plan demo).
	{link: "fw<->sw", device: "FW-1", peer: "SW-CORE", iface: "Gi0/0", capacity: 10e9, txBase: 0.30, rxBase: 0.45},
	{link: "sw<->rack1", device: "SW-CORE", peer: "RACK1-TOR", iface: "Te1/0/1", capacity: 10e9, txBase: 0.40, rxBase: 0.25},
	{link: "sw<->rack2", device: "SW-CORE", peer: "RACK2-TOR", iface: "Te1/0/2", capacity: 10e9, txBase: 0.25, rxBase: 0.35},
	{link: "sw<->storage", device: "SW-CORE", peer: "STORAGE", iface: "Te1/0/3", capacity: 10e9, txBase: 0.55, rxBase: 0.60},
	// Global backbone (world-map demo): USA <-> Europe <-> Middle East.
	{link: "nyc<->lon", device: "NYC", peer: "LON", iface: "TAT-14", capacity: 100e9, txBase: 0.45, rxBase: 0.35},
	{link: "nyc<->fra", device: "NYC", peer: "FRA", iface: "AC-2", capacity: 100e9, txBase: 0.30, rxBase: 0.40},
	{link: "lon<->fra", device: "LON", peer: "FRA", iface: "PEB-1", capacity: 100e9, txBase: 0.25, rxBase: 0.25},
	{link: "lon<->dxb", device: "LON", peer: "DXB", iface: "EIG-1", capacity: 100e9, txBase: 0.50, rxBase: 0.30},
	{link: "fra<->dxb", device: "FRA", peer: "DXB", iface: "SMW-5", capacity: 100e9, txBase: 0.35, rxBase: 0.45},
	// In-rack cables (rack-cabling demo): router/firewall/switch trunks and
	// switch-to-server NIC runs inside one rack.
	{link: "rtr:1<->fw:1", device: "R-RTR", peer: "R-FW", iface: "Ge0/1", capacity: 10e9, txBase: 0.35, rxBase: 0.45},
	{link: "fw:2<->sw1:1", device: "R-FW", peer: "R-SW1", iface: "P2", capacity: 10e9, txBase: 0.35, rxBase: 0.40},
	{link: "sw1:8<->sw2:8", device: "R-SW1", peer: "R-SW2", iface: "Gi0/8", capacity: 10e9, txBase: 0.25, rxBase: 0.30},
	{link: "sw1:2<->srv1:eth0", device: "R-SW1", peer: "SRV-1", iface: "Gi0/2", capacity: 1e9, txBase: 0.40, rxBase: 0.55},
	{link: "sw1:3<->srv2:eth0", device: "R-SW1", peer: "SRV-2", iface: "Gi0/3", capacity: 1e9, txBase: 0.30, rxBase: 0.45},
	{link: "sw2:2<->srv3:eth0", device: "R-SW2", peer: "SRV-3", iface: "Gi0/2", capacity: 1e9, txBase: 0.55, rxBase: 0.65},
	{link: "sw2:3<->srv1:eth1", device: "R-SW2", peer: "SRV-1", iface: "Gi0/3", capacity: 1e9, txBase: 0.10, rxBase: 0.15},
	{link: "sw2:4<->nas:eth0", device: "R-SW2", peer: "NAS-1", iface: "Gi0/4", capacity: 1e9, txBase: 0.35, rxBase: 0.60},
}

var simDevices = []string{
	"CORE-A", "CORE-B", "EDGE-1", "EDGE-2", "SITE-ATL", "SITE-DFW", "SITE-NYC", "INET",
	"AGG-A", "AGG-B", "DC-WEST", "DC-EAST", "FW-1", "SW-CORE", "RACK1-TOR", "RACK2-TOR", "STORAGE",
	"NYC", "LON", "FRA", "DXB",
	"R-RTR", "R-FW", "R-SW1", "R-SW2", "SRV-1", "SRV-2", "SRV-3", "SAN-1", "NAS-1", "PDU-A", "PDU-B",
}

// SITE-DFW flaps: down for ~2 minutes out of every 10 (drives node status
// coloring and, via the incident flag above, the incident-replay dashboard).
const flapPeriod = 10 * time.Minute
const flapDown = 2 * time.Minute
const flappingDevice = "SITE-DFW"

// SITE-ATL saturation event: ~90 seconds of near-line-rate every 7 minutes.
const satPeriod = 7 * time.Minute
const satBurst = 90 * time.Second

var (
	// Original test series, kept for the legacy DEV dashboard.
	wmBandwidthVaried = promauto.NewGauge(prometheus.GaugeOpts{
		Name:        "wm_bandwidth_data",
		Help:        "Test data for the weathermap plugin.",
		ConstLabels: prometheus.Labels{"type": "varied"},
	})
	wmBandwidthConstant = promauto.NewGauge(prometheus.GaugeOpts{
		Name:        "wm_bandwidth_data",
		Help:        "Test data for the weathermap plugin.",
		ConstLabels: prometheus.Labels{"type": "constant"},
	})

	// Simulated WAN series.
	wmLinkBps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_link_bps",
		Help: "Simulated link throughput in bits per second.",
	}, []string{"link", "device", "peer", "interface", "direction"})
	wmLinkErrors = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_link_errors",
		Help: "Simulated link input errors per second.",
	}, []string{"link"})
	wmLinkDiscards = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_link_discards",
		Help: "Simulated link discards per second.",
	}, []string{"link"})
	wmDeviceStatus = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_device_status",
		Help: "Simulated device status (1 = up, 0 = down).",
	}, []string{"device"})
	wmLatencyMs = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_latency_ms",
		Help: "Simulated device round-trip latency in milliseconds.",
	}, []string{"device"})
	wmPacketLossPct = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_packet_loss_pct",
		Help: "Simulated device packet loss percentage.",
	}, []string{"device"})
	wmLinkStatus = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_link_status",
		Help: "Simulated link operational status, like ifOperStatus (1 = up, 0 = down).",
	}, []string{"link"})
	wmPortStatus = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_port_status",
		Help: "Simulated switch port status (0 = down, 1 = up, 2 = admin-disabled).",
	}, []string{"device", "port"})
	wmPowerWatts = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_power_watts",
		Help: "Simulated server power draw in watts per feed (rack-cabling demo).",
	}, []string{"device", "feed"})
)

// Port map for the rack demo: RACK1-TOR's 24 access ports + 2 uplinks.
// Ports 7 and 19 are hard down (unpatched), port 13 flaps on a 5-minute
// cycle, ports 23/24 are admin-disabled, everything else is up.
const rackDevice = "RACK1-TOR"
const portFlapPeriod = 5 * time.Minute
const portFlapDown = 90 * time.Second

func simulatePorts(now time.Time) {
	portFlapping := inWindow(now, portFlapPeriod, portFlapDown)
	for p := 1; p <= 24; p++ {
		port := "Gi1/0/" + strconv.Itoa(p)
		status := 1.0
		switch {
		case p == 7 || p == 19:
			status = 0
		case p == 13 && portFlapping:
			status = 0
		case p == 23 || p == 24:
			status = 2
		}
		wmPortStatus.WithLabelValues(rackDevice, port).Set(status)
	}
	// 10G uplinks to the core switch.
	wmPortStatus.WithLabelValues(rackDevice, "Te1/1/1").Set(1)
	wmPortStatus.WithLabelValues(rackDevice, "Te1/1/2").Set(1)

	// Multi-device rack (rack-cabling demo): SW1 port 5 is hard down, SRV-2's
	// standby NIC is down, SRV-3's iLO is unreachable, PDU-A outlet 8 is off.
	for p := 1; p <= 8; p++ {
		s1 := 1.0
		if p == 5 {
			s1 = 0
		}
		wmPortStatus.WithLabelValues("R-SW1", "Gi0/"+strconv.Itoa(p)).Set(s1)
		wmPortStatus.WithLabelValues("R-SW2", "Gi0/"+strconv.Itoa(p)).Set(1)
	}
	for p := 1; p <= 4; p++ {
		wmPortStatus.WithLabelValues("R-RTR", "Ge0/"+strconv.Itoa(p)).Set(1)
		wmPortStatus.WithLabelValues("R-FW", "P"+strconv.Itoa(p)).Set(1)
	}
	for _, srv := range []string{"SRV-1", "SRV-2", "SRV-3"} {
		wmPortStatus.WithLabelValues(srv, "eth0").Set(1)
		eth1 := 1.0
		if srv == "SRV-2" {
			eth1 = 0
		}
		wmPortStatus.WithLabelValues(srv, "eth1").Set(eth1)
		ilo := 1.0
		if srv == "SRV-3" {
			ilo = 0
		}
		wmPortStatus.WithLabelValues(srv, "ilo").Set(ilo)
		// Dual power feeds: psu-a on PDU-A, psu-b on PDU-B. SRV-3's A feed is
		// plugged into PDU-A's dead outlet 8, so its full draw shifts to the B
		// feed — the redundancy story on the rack-cabling dashboard.
		total := 280 + 140*math.Abs(math.Sin(float64(now.UnixMilli())/900000+float64(len(srv))))
		psuA, psuB := 1.0, 1.0
		wattsA, wattsB := total*0.55, total*0.45
		if srv == "SRV-3" {
			psuA = 0
			wattsA = 0
			wattsB = total
		}
		// SRV-2 has a single supply (diversity in the demo rack); the others
		// are dual-fed from PDU-A and PDU-B.
		if srv == "SRV-2" {
			wattsA = total
		}
		wmPortStatus.WithLabelValues(srv, "psu-a").Set(psuA)
		wmPowerWatts.WithLabelValues(srv, "a").Set(wattsA)
		if srv != "SRV-2" {
			wmPortStatus.WithLabelValues(srv, "psu-b").Set(psuB)
			wmPowerWatts.WithLabelValues(srv, "b").Set(wattsB)
		}
	}
	// NAS-1: eth0 to R-SW2, eth1 left unpatched (admin-disabled), dual PSUs
	// sharing a steadier load than the servers.
	wmPortStatus.WithLabelValues("NAS-1", "eth0").Set(1)
	wmPortStatus.WithLabelValues("NAS-1", "eth1").Set(2)
	wmPortStatus.WithLabelValues("NAS-1", "psu-a").Set(1)
	wmPortStatus.WithLabelValues("NAS-1", "psu-b").Set(1)
	nas := 420 + 60*math.Abs(math.Sin(float64(now.UnixMilli())/1200000))
	wmPowerWatts.WithLabelValues("NAS-1", "a").Set(nas * 0.5)
	wmPowerWatts.WithLabelValues("NAS-1", "b").Set(nas * 0.5)
	// SAN-1: both controllers' FC ports up, dual PSUs.
	wmPortStatus.WithLabelValues("SAN-1", "fc-a").Set(1)
	wmPortStatus.WithLabelValues("SAN-1", "fc-b").Set(1)
	wmPortStatus.WithLabelValues("SAN-1", "psu-a").Set(1)
	wmPortStatus.WithLabelValues("SAN-1", "psu-b").Set(1)
	san := 520 + 50*math.Abs(math.Sin(float64(now.UnixMilli())/1500000+1))
	wmPowerWatts.WithLabelValues("SAN-1", "a").Set(san * 0.5)
	wmPowerWatts.WithLabelValues("SAN-1", "b").Set(san * 0.5)
	// PDU outlets: PDU-A's outlet 8 (SRV-3's A feed) is off.
	for o := 1; o <= 12; o++ {
		v := 1.0
		if o == 8 {
			v = 0
		}
		wmPortStatus.WithLabelValues("PDU-A", "outlet"+strconv.Itoa(o)).Set(v)
		wmPortStatus.WithLabelValues("PDU-B", "outlet"+strconv.Itoa(o)).Set(1)
	}
}

// diurnal maps wall-clock time onto a compressed "day" so a full peak/trough
// cycle is visible within a dashboard hour: value in [0.6, 1.4].
func diurnal(t time.Time) float64 {
	const dayPeriod = 40 * time.Minute
	phase := float64(t.UnixMilli()%dayPeriod.Milliseconds()) / float64(dayPeriod.Milliseconds())
	return 1 + 0.4*math.Sin(2*math.Pi*phase)
}

func inWindow(t time.Time, period, width time.Duration) bool {
	return t.UnixMilli()%period.Milliseconds() < width.Milliseconds()
}

func simulate(p *perlin.Perlin, step int, now time.Time) {
	day := diurnal(now)
	deviceDown := inWindow(now, flapPeriod, flapDown)

	for li, l := range simLinks {
		// Independent noise streams per link/direction, roughly [0.75, 1.25].
		noiseTx := 1 + 0.5*p.Noise2D(float64(step)/80, float64(li))
		noiseRx := 1 + 0.5*p.Noise2D(float64(step)/80, float64(li)+100)

		tx := l.txBase * day * noiseTx * l.capacity
		rx := l.rxBase * day * noiseRx * l.capacity

		// Staggered micro-bursts (~45s every 13 min, offset per link) so the
		// map keeps changing like a real enterprise network.
		if inWindow(now.Add(-time.Duration(li)*97*time.Second), 13*time.Minute, 45*time.Second) {
			tx *= 1.6
			rx *= 1.4
		}

		if l.saturates && inWindow(now, satPeriod, satBurst) {
			tx = 0.97 * l.capacity
		}

		// Real-world semantics: a down interface stops counting, so its rate
		// is exactly zero — the historical graph shows the collapse and then
		// flatlines, exactly what SNMP ifOperStatus + counters would produce.
		// This covers both permanently-down links and links whose device is
		// down during an incident window.
		linkUp := 1.0
		if l.hardDown || (l.incident && deviceDown) {
			linkUp = 0
			tx = 0
			rx = 0
		}
		wmLinkStatus.WithLabelValues(l.link).Set(linkUp)

		wmLinkBps.WithLabelValues(l.link, l.device, l.peer, l.iface, "tx").Set(math.Min(tx, l.capacity))
		wmLinkBps.WithLabelValues(l.link, l.device, l.peer, l.iface, "rx").Set(math.Min(rx, l.capacity))

		// Errors/discards stay near zero except when a link runs hot.
		util := math.Max(tx, rx) / l.capacity
		errRate := math.Max(0, (util-0.85)*200) * math.Abs(p.Noise1D(float64(step)/30+float64(li)))
		wmLinkErrors.WithLabelValues(l.link).Set(errRate)
		wmLinkDiscards.WithLabelValues(l.link).Set(errRate * 2.5)
	}

	for di, d := range simDevices {
		status := 1.0
		latency := 8 + 20*math.Abs(p.Noise1D(float64(step)/60+float64(di)*10))
		loss := 0.5 * math.Abs(p.Noise1D(float64(step)/45+float64(di)*20))

		if d == flappingDevice && deviceDown {
			status = 0
			latency = 0
			loss = 100
		}

		wmDeviceStatus.WithLabelValues(d).Set(status)
		wmLatencyMs.WithLabelValues(d).Set(latency)
		wmPacketLossPct.WithLabelValues(d).Set(loss)
	}
}

func main() {
	log.Info("Starting weathermap testing data exporter")

	p := perlin.NewPerlin(2, 1, 3, 0)

	go func() {
		i := 0
		for {
			now := time.Now()

			// Legacy series for the DEV migration-fixture dashboard.
			val := (p.Noise1D(float64(i)/100) + 0.5) * maxBandwidth
			wmBandwidthVaried.Set(val)
			wmBandwidthConstant.Set(constantPercentage * maxBandwidth)

			simulate(p, i, now)
			simulatePorts(now)
			simulateBGP(i, now)
			simulatePON(p, i, now)
			simulateDWDM(p, i, now)
			simulateSFP(p, i, now)
			simulateMicrowave(p, i, now)
			simulateLeafSpine(p, i, now)
			simulateSDWAN(p, i, now)
			simulateMPLS(p, i, now)
			simulateIX(p, i, now)
			simulateCloud(p, i, now)

			i++
			time.Sleep(updateDelay)
		}
	}()

	http.Handle("/metrics", promhttp.Handler())
	http.HandleFunc("/floorplan.svg", serveFloorplan)
	http.HandleFunc("/pon.svg", servePON)
	http.HandleFunc("/worldmap.svg", serveWorldmap)
	http.HandleFunc("/rack.svg", serveRack)
	http.HandleFunc("/rack2.svg", serveRack2)
	log.Infof("Starting exporter: http://%s/metrics", address)
	log.Fatal(http.ListenAndServe(address, nil))
}

// worldmapSVG is "BlankMap-World-Equirectangular.svg" from Wikimedia Commons
// (public domain), recolored for dark dashboards and wrapped in a 900x620
// canvas so node positions in the global-backbone demo map 1:1 to pixels.
//
//go:embed assets/worldmap.svg
var worldmapSVG []byte

func serveWorldmap(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "image/svg+xml")
	w.Header().Set("Cache-Control", "max-age=3600")
	_, _ = w.Write(worldmapSVG)
}

// serveRack returns a rack/switch faceplate diagram used as the background by
// the rack port-status demo dashboard: a 1U 24-port switch drawn inside a rack
// outline. The port squares themselves are weathermap nodes colored by status.
func serveRack(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "image/svg+xml")
	w.Header().Set("Cache-Control", "max-age=3600")
	_, _ = w.Write([]byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 620">
  <rect width="900" height="620" fill="#14161c"/>
  <!-- rack frame -->
  <rect x="120" y="40" width="660" height="540" rx="10" fill="#1b1e26" stroke="#4a5162" stroke-width="4"/>
  <line x1="150" y1="40" x2="150" y2="580" stroke="#2e3340" stroke-width="2"/>
  <line x1="750" y1="40" x2="750" y2="580" stroke="#2e3340" stroke-width="2"/>
  <!-- rail holes -->
  <g fill="#2e3340">` + rackHoles() + `</g>
  <!-- 1U switch: RACK1-TOR -->
  <rect x="160" y="150" width="580" height="150" rx="6" fill="#232a38" stroke="#39445a" stroke-width="3"/>
  <text x="175" y="180" fill="#6b7280" font-family="sans-serif" font-size="20">RACK1-TOR — 24x 1GbE + 2x 10GbE uplinks</text>
  <!-- patch panel + blank units -->
  <rect x="160" y="330" width="580" height="60" rx="6" fill="#1f2430" stroke="#2e3340" stroke-width="2"/>
  <text x="175" y="367" fill="#4a5162" font-family="sans-serif" font-size="16">patch panel</text>
  <rect x="160" y="420" width="580" height="60" rx="6" fill="#1f2430" stroke="#2e3340" stroke-width="2"/>
  <rect x="160" y="60" width="580" height="60" rx="6" fill="#1f2430" stroke="#2e3340" stroke-width="2"/>
  <text x="175" y="97" fill="#4a5162" font-family="sans-serif" font-size="16">cable management</text>
</svg>`))
}

func rackHoles() string {
	out := ""
	for y := 60; y <= 560; y += 25 {
		out += `<circle cx="135" cy="` + itoa(y) + `" r="4"/><circle cx="765" cy="` + itoa(y) + `" r="4"/>`
	}
	return out
}

// serveRack2 returns the rear elevation of a multi-device rack (router,
// firewall, two access switches, patch panel, three servers) plus a vertical
// PDU strip. Used as the background of the rack-cabling demo dashboard; the
// port/NIC/PSU/outlet squares are weathermap nodes and the cables are links
// routed through the left (network) and right (power) cable channels.
// RACK B-02 for the rack-cabling demos: a 28U rack at 32 px per U, cabling
// side, laid out like a company rack elevation: patch panel and network gear
// at the top, each with a cable manager, then out-of-band console, servers,
// KVM drawer, SAN and NAS storage, and a UPS at the bottom, with blank panels
// between the groups. Two vertical PDUs carry 12 C13 outlets each. Every
// port, NIC, PSU inlet and outlet sits where buildRackCabling
// (testing/scripts/generate-scenario-dashboards.js) places its status node, so
// change both together.
func serveRack2(w http.ResponseWriter, r *http.Request) {
	const top, pitch, units = 66, 32, 28
	const fx, fw = 260, 500 // faceplate left edge and width
	row := func(i int) int { return top + i*pitch }
	label := func(y int, name, kind string) string {
		return `<text x="270" y="` + itoa(y+13) + `" fill="#d5dae3" font-family="sans-serif" font-size="11" font-weight="600">` + name + `</text>` +
			`<text x="270" y="` + itoa(y+25) + `" fill="#7d8698" font-family="sans-serif" font-size="8.5">` + kind + `</text>`
	}
	plate := func(y, u int, fill string) string {
		return `<rect x="` + itoa(fx) + `" y="` + itoa(y+1) + `" width="` + itoa(fw) + `" height="` + itoa(u*pitch-2) + `" rx="3" fill="` + fill + `" stroke="#3a4558" stroke-width="1.5"/>`
	}
	box := func(x, y, bw, bh int) string {
		return `<rect x="` + itoa(x) + `" y="` + itoa(y) + `" width="` + itoa(bw) + `" height="` + itoa(bh) + `" rx="3" fill="#1b2027" stroke="#4a5162" stroke-width="1.2"/>`
	}
	blank := func(i int) string {
		y := row(i)
		return `<rect x="` + itoa(fx) + `" y="` + itoa(y+1) + `" width="` + itoa(fw) + `" height="` + itoa(pitch-2) + `" rx="3" fill="#191c23" stroke="#2a303b" stroke-width="1"/>` +
			`<circle cx="` + itoa(fx+10) + `" cy="` + itoa(y+16) + `" r="2.5" fill="#2e3340"/><circle cx="` + itoa(fx+fw-10) + `" cy="` + itoa(y+16) + `" r="2.5" fill="#2e3340"/>`
	}

	// Rails: three holes per U, U numbers counted from the bottom.
	rails := `<g fill="#2e3340">`
	numbers := `<g fill="#5a6478" font-family="sans-serif" font-size="9" text-anchor="end">`
	for i := 0; i < units; i++ {
		y := row(i)
		for _, dy := range []int{6, 16, 26} {
			rails += `<circle cx="140" cy="` + itoa(y+dy) + `" r="2.5"/><circle cx="780" cy="` + itoa(y+dy) + `" r="2.5"/>`
		}
		numbers += `<text x="112" y="` + itoa(y+19) + `">` + itoa(units-i) + `</text>`
	}
	rails += `</g>`
	numbers += `</g>`

	dev := ""
	// U28: fiber patch panel, where the carrier's WAN handoff lands.
	dev += plate(row(0), 1, "#1d2533") + label(row(0), "PP-01", "fiber patch panel · 12 LC")
	for c := 0; c < 12; c++ {
		x := 420 + 26*c
		dev += `<rect x="` + itoa(x) + `" y="` + itoa(row(0)+10) + `" width="8" height="12" rx="1.5" fill="#0e1014" stroke="#4a5162"/>` +
			`<rect x="` + itoa(x+10) + `" y="` + itoa(row(0)+10) + `" width="8" height="12" rx="1.5" fill="#0e1014" stroke="#4a5162"/>`
	}
	// U27, U25, U23, U21, U19: cable managers under each network device.
	for _, i := range []int{1, 3, 5, 7, 9} {
		dev += fpCableManager(fx, row(i), fw, pitch)
	}
	// U26 router, U24 firewall: four ports each.
	dev += plate(row(2), 1, "#1d2533") + label(row(2), "R-RTR", "1U edge router") + fpSFP(690, row(2)+16) + fpSFP(732, row(2)+16)
	dev += plate(row(4), 1, "#1d2533") + label(row(4), "R-FW", "1U firewall") + fpFan(725, row(4)+16, 11)
	for p := 0; p < 4; p++ {
		dev += fpPortFrame(450+50*p, row(2)+16) + fpPortFrame(450+50*p, row(4)+16)
	}
	// U22, U20: 8-port access switches.
	dev += plate(row(6), 1, "#1d2533") + label(row(6), "R-SW1", "1U access switch")
	dev += plate(row(8), 1, "#1d2533") + label(row(8), "R-SW2", "1U access switch")
	for p := 0; p < 8; p++ {
		dev += fpPortFrame(420+42*p, row(6)+16) + fpPortFrame(420+42*p, row(8)+16)
	}
	dev += fpGroupTab(405, 561, row(6)+30) + fpGroupTab(573, 729, row(6)+30) +
		fpGroupTab(405, 561, row(8)+30) + fpGroupTab(573, 729, row(8)+30)
	// U18: out-of-band console server: serial lines to every device's console.
	dev += plate(row(10), 1, "#1d2533") + label(row(10), "OOB-1", "1U console server")
	for c := 0; c < 8; c++ {
		dev += fpRJ45(430+30*c, row(10)+16)
	}
	dev += fpRJ45(700, row(10)+16) + `<text x="714" y="` + itoa(row(10)+20) + `" fill="#5a6478" font-family="sans-serif" font-size="8">mgmt</text>`
	dev += blank(11)

	// Servers: SRV-1 (2U, U16-15), SRV-2 (1U, U14), SRV-3 (2U, U13-12). NICs
	// and iLO on the I/O row, A/B PSU inlets on the right; SRV-2 has one PSU.
	// io is the I/O row's offset from the server's top edge.
	server := func(i, u, io int, name string, dual bool) string {
		y := row(i)
		cy := y + io
		out := plate(y, u, "#232a38") + label(y, name, itoa(u)+"U server")
		if u == 2 {
			out += fpVent(350, y+6, 130, 22)
		} else {
			out += fpVent(350, y+8, 130, 16)
		}
		out += fpPortFrame(530, cy) + fpPortFrame(585, cy) + fpPortFrame(640, cy)
		if dual {
			out += box(678, y+4, 80, u*pitch-8) + fpPortFrame(700, cy) + fpPortFrame(740, cy)
		} else {
			out += box(718, y+4, 40, u*pitch-8) + fpPortFrame(740, cy)
		}
		return out
	}
	// SRV-1's I/O row sits high to leave room under it for its second NIC's run.
	dev += server(12, 2, 32, "SRV-1", true) + server(14, 1, 16, "SRV-2", false) + server(15, 2, 40, "SRV-3", true)

	// U11: KVM console drawer (folded).
	kvm := row(17)
	dev += plate(kvm, 1, "#20242c") + label(kvm, "KVM-1", "1U console drawer") +
		`<rect x="420" y="` + itoa(kvm+12) + `" width="250" height="8" rx="4" fill="#2a303c" stroke="#3a4558"/>` +
		`<rect x="700" y="` + itoa(kvm+9) + `" width="40" height="14" rx="3" fill="none" stroke="#4a5162" stroke-width="1.5"/>`
	dev += blank(18)

	// U9-8: SAN-1, a 2U block-storage array: small-form-factor drives, two
	// controllers (one FC port each, stacked) and dual PSUs.
	san := row(19)
	dev += plate(san, 2, "#20242c") + label(san, "SAN-1", "2U storage array · FC")
	for c := 0; c < 12; c++ {
		dev += `<rect x="` + itoa(360+17*c) + `" y="` + itoa(san+8) + `" width="13" height="48" rx="1.5" fill="#2a303c" stroke="#3a4558"/>` +
			`<circle cx="` + itoa(366+17*c) + `" cy="` + itoa(san+13) + `" r="1.3" fill="#4a5162"/>`
	}
	dev += box(574, san+4, 52, 26) + box(574, san+34, 52, 26) +
		fpPortFrame(600, san+16) + fpPortFrame(600, san+48) +
		box(678, san+4, 80, 56) + fpFan(700, san+16, 7) + fpFan(740, san+16, 7) +
		fpPortFrame(700, san+48) + fpPortFrame(740, san+48)

	// U7-4: NAS-1, 4U file storage: twelve 3.5" bays, two 10G ports, dual PSUs.
	nas := row(21)
	dev += plate(nas, 4, "#20242c") + label(nas, "NAS-1", "4U file storage · 12 bays")
	for rr := 0; rr < 2; rr++ {
		for c := 0; c < 6; c++ {
			dev += fpDriveBay(380+48*c, nas+12+30*rr)
		}
	}
	dev += fpVent(270, nas+70, 180, 24) +
		fpPortFrame(500, nas+108) + fpPortFrame(550, nas+108) +
		box(678, nas+52, 80, 72) + fpFan(700, nas+68, 7) + fpFan(740, nas+68, 7) +
		fpPortFrame(700, nas+108) + fpPortFrame(740, nas+108)
	dev += blank(25)

	// U2-1: UPS-1 feeding PDU-A. Drawn only: its load and battery are not
	// simulated.
	ups := row(26)
	dev += plate(ups, 2, "#1e2229") + label(ups, "UPS-1", "2U UPS · 3 kVA") +
		`<rect x="400" y="` + itoa(ups+12) + `" width="110" height="40" rx="3" fill="#0d1210" stroke="#2e3340" stroke-width="1.2"/>` +
		`<g fill="#2f4a3a">`
	for b := 0; b < 5; b++ {
		dev += `<rect x="` + itoa(410+18*b) + `" y="` + itoa(ups+24) + `" width="12" height="16" rx="1.5"/>`
	}
	dev += `</g>` + fpVent(530, ups+10, 70, 44)
	for o := 0; o < 4; o++ {
		dev += fpC13(630+36*o, ups+34)
	}

	// Vertical PDUs: header with name, load display and breaker, then twelve
	// C13 outlets 60 px apart.
	pdu := func(x int, name, feed string) string {
		cx := x + 28
		out := `<rect x="` + itoa(x) + `" y="70" width="56" height="888" rx="6" fill="#1f2430" stroke="#39445a" stroke-width="2.5"/>` +
			`<text x="` + itoa(cx) + `" y="90" text-anchor="middle" fill="#d5dae3" font-family="sans-serif" font-size="11" font-weight="600">` + name + `</text>` +
			`<rect x="` + itoa(x+8) + `" y="100" width="40" height="18" rx="2" fill="#0d1210" stroke="#2e3340"/>` +
			`<text x="` + itoa(cx) + `" y="113" text-anchor="middle" fill="#6fae7c" font-family="monospace" font-size="9">16 A</text>` +
			`<rect x="` + itoa(x+14) + `" y="128" width="28" height="14" rx="2" fill="#262c38" stroke="#3a4558"/>` +
			`<rect x="` + itoa(x+18) + `" y="131" width="8" height="8" rx="1" fill="#5a6478"/>`
		for o := 1; o <= 12; o++ {
			out += fpC13(cx, 190+60*(o-1))
		}
		// Input cord out of the bottom of the strip; the feed is named above it.
		return out + `<path d="M` + itoa(cx) + `,958 V974" stroke="#3a4558" stroke-width="5" stroke-linecap="round"/>` +
			`<text x="` + itoa(cx) + `" y="60" text-anchor="middle" fill="#8a93a5" font-family="sans-serif" font-size="10">` + feed + `</text>`
	}

	w.Header().Set("Content-Type", "image/svg+xml")
	w.Header().Set("Cache-Control", "max-age=3600")
	_, _ = w.Write([]byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 1010">
  <rect width="1100" height="1010" fill="#14161c"/>
  <text x="120" y="32" fill="#c7cdd9" font-family="sans-serif" font-size="17" font-weight="600">RACK B-02 — 28U, cabling side</text>
  <rect x="120" y="50" width="680" height="922" rx="8" fill="#1b1e26" stroke="#4a5162" stroke-width="4"/>
  ` + rails + numbers + `
  <!-- left cable channel -->
  <rect x="152" y="58" width="100" height="906" rx="4" fill="#181c24" stroke="#252b36" stroke-width="1"/>
  <text x="160" y="72" fill="#4a5568" font-family="sans-serif" font-size="9">CABLES</text>
  ` + dev + `
  ` + pdu(870, "PDU-A", "A feed · UPS") + pdu(970, "PDU-B", "B feed · utility") + `
  <g font-family="sans-serif" font-size="11">
    <rect x="120" y="980" width="440" height="26" rx="4" fill="#181c24" stroke="#2e3340"/>
    <rect x="132" y="988" width="10" height="10" rx="2" fill="#73BF69"/><text x="147" y="997" fill="#8a93a5">up</text>
    <rect x="173" y="988" width="10" height="10" rx="2" fill="#F2495C"/><text x="188" y="997" fill="#8a93a5">down / off</text>
    <rect x="255" y="988" width="10" height="10" rx="2" fill="#55575c"/><text x="270" y="997" fill="#8a93a5">disabled</text>
    <text x="332" y="997" fill="#8a93a5">thick = data · thin = power (W)</text>
  </g>
</svg>`))
}

// serveFloorplan returns a simple server-room floor plan used as the map
// background by the floor-plan demo dashboard (port 8080 is published by the
// docker-compose so the browser can load it).
func serveFloorplan(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "image/svg+xml")
	w.Header().Set("Cache-Control", "max-age=3600")
	_, _ = w.Write([]byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 620">
  <rect width="900" height="620" fill="#14161c"/>
  <g stroke="#2e3340" stroke-width="1">` +
		gridLines() + `
  </g>
  <g fill="none" stroke="#4a5162" stroke-width="3">
    <rect x="40" y="40" width="820" height="540" rx="8"/>
    <rect x="70" y="70" width="220" height="180" rx="4"/>
    <rect x="70" y="330" width="220" height="220" rx="4"/>
    <rect x="360" y="70" width="480" height="200" rx="4"/>
    <rect x="360" y="330" width="220" height="220" rx="4"/>
    <rect x="620" y="330" width="220" height="220" rx="4"/>
  </g>
  <g fill="#6b7280" font-family="sans-serif" font-size="18">
    <text x="80" y="95">MDF / Entrance</text>
    <text x="80" y="355">UPS &amp; Power</text>
    <text x="370" y="95">Server Room</text>
    <text x="370" y="355">Rack Row 1</text>
    <text x="630" y="355">Rack Row 2</text>
  </g>
</svg>`))
}

func gridLines() string {
	out := ""
	for x := 0; x <= 900; x += 60 {
		out += `<line x1="` + itoa(x) + `" y1="0" x2="` + itoa(x) + `" y2="620"/>`
	}
	for y := 0; y <= 620; y += 60 {
		out += `<line x1="0" y1="` + itoa(y) + `" x2="900" y2="` + itoa(y) + `"/>`
	}
	return out
}

func itoa(n int) string {
	return strconv.Itoa(n)
}
