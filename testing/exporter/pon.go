package main

// Simulated FTTx access network for the PON demo dashboard (#468), laid out
// after the PON application diagram in OptCore's "Passive Optical Network
// (PON) Knowledge Introduction": one OLT whose GPON port feeds a splitter
// that serves FTTO (SBU), base-station backhaul (CBU), FTTH (ONT) and FTTB
// (MxU) customers, plus GE links to a VIP ONT and an FTTC curb unit, and
// uplinks to SDH (E1/STM-1) and a packet network (GE).
//
// The numbers add up the way a real PON does: each ONU's branch carries the
// sum of its subscribers' traffic plus GEM framing overhead, the OLT's PON
// port carries the sum of its branches, and the uplinks split TDM voice
// (SDH) from packet data (PSN). Links are named A<->Z with A on the network
// side, so "tx" is downstream (toward subscribers) on every access link.

import (
	"math"
	"net/http"
	"time"

	"github.com/aquilax/go-perlin"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var (
	wmPonBps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_pon_bps",
		Help: "Simulated FTTx/PON link throughput in bits per second (tx = A->Z, downstream on access links).",
	}, []string{"link", "direction"})
	wmPonLinkStatus = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_pon_link_status",
		Help: "Simulated FTTx/PON link operational status (1 = up, 0 = down).",
	}, []string{"link"})
	wmPonRxDbm = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_pon_rx_dbm",
		Help: "Simulated optical receive power at each ONU/ONT in dBm.",
	}, []string{"onu"})
	wmPonOnuStatus = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_pon_onu_status",
		Help: "Simulated ONU/ONT status (1 = up, 0 = loss of signal).",
	}, []string{"onu"})
)

// A subscriber-side link: steady-state downstream and upstream rates in bps,
// before the diurnal cycle and noise are applied.
type ponLeaf struct {
	link  string
	onu   string // the unit it hangs off
	down  float64
	up    float64
	cap   float64
	voice bool // TDM voice, carried to the PSTN/PLMN over SDH
}

var ponLeaves = []ponLeaf{
	// FTTO: a business on a single business unit.
	{link: "sbu<->router", onu: "SBU", down: 60e6, up: 20e6, cap: 1e9},
	{link: "sbu<->pbx", onu: "SBU", down: 1.5e6, up: 1.5e6, cap: 100e6, voice: true},
	{link: "sbu<->switch", onu: "SBU", down: 40e6, up: 15e6, cap: 1e9},
	// Base-station backhaul: E1s from a 2G BTS and a 3G NodeB to the CBU.
	{link: "cbu<->bts", onu: "CBU", down: 1.0e6, up: 1.0e6, cap: 2.048e6, voice: true},
	{link: "cbu<->nodeb", onu: "CBU", down: 1.2e6, up: 1.1e6, cap: 2.048e6, voice: true},
	// FTTH: a home ONT with a PC, a phone and an IPTV set-top box.
	{link: "ont<->pc", onu: "ONT-H", down: 90e6, up: 12e6, cap: 1e9},
	{link: "ont<->phone", onu: "ONT-H", down: 0.1e6, up: 0.1e6, cap: 100e6},
	{link: "ont<->stb", onu: "ONT-H", down: 12e6, up: 0.2e6, cap: 100e6},
	// FTTB: a multi-dwelling unit in the basement of an apartment building.
	{link: "mxu<->building", onu: "MXU", down: 160e6, up: 45e6, cap: 1e9},
	// FTTC: a curb unit with VDSL2 drops to two houses.
	{link: "curb<->home-1", onu: "CURB", down: 30e6, up: 6e6, cap: 100e6},
	{link: "curb<->home-2", onu: "CURB", down: 20e6, up: 4e6, cap: 100e6},
	// VIP: a business campus on a dedicated GE ONT.
	{link: "vip-ont<->vip", onu: "VIP-ONT", down: 110e6, up: 35e6, cap: 1e9},
}

// The units behind the splitter share the OLT's GPON port; the VIP ONT and
// the curb unit have their own GE links from the OLT.
var ponBranches = []struct{ link, onu string }{
	{"splitter<->sbu", "SBU"},
	{"splitter<->cbu", "CBU"},
	{"splitter<->ont", "ONT-H"},
	{"splitter<->mxu", "MXU"},
}

// Every unit with optics, and its typical receive power. GPON class B+
// optics work down to about -28 dBm; the point-to-point GE optics (VIP,
// curb) run much hotter. The one list every unit's series come from.
var ponUnits = []struct {
	name string
	rx   float64
}{
	{"SBU", -19.5}, {"CBU", -21.2}, {"ONT-H", -23.8}, {"MXU", -18.4}, {"VIP-ONT", -9.5}, {"CURB", -11.2},
}

const gponDown = 2.48832e9
const gponUp = 1.24416e9
const gemOverhead = 1.03

// The home ONT's drop fiber gets bent for 90 seconds every 9 minutes: its
// receive power falls below the B+ sensitivity and the ONT loses signal.
const ponFaultPeriod = 9 * time.Minute
const ponFaultWidth = 90 * time.Second
const ponFaultUnit = "ONT-H"

func setPon(link string, tx, rx, capTx, capRx float64, up bool) {
	if !up {
		tx, rx = 0, 0
	}
	status := 1.0
	if !up {
		status = 0
	}
	wmPonBps.WithLabelValues(link, "tx").Set(math.Min(tx, capTx))
	wmPonBps.WithLabelValues(link, "rx").Set(math.Min(rx, capRx))
	wmPonLinkStatus.WithLabelValues(link).Set(status)
}

func simulatePON(p *perlin.Perlin, step int, now time.Time) {
	day := diurnal(now)
	fault := inWindow(now, ponFaultPeriod, ponFaultWidth)

	// Optical levels and unit status first: a unit without light passes no traffic.
	unitUp := map[string]bool{}
	for i, u := range ponUnits {
		onu := u.name
		rx := u.rx + 0.25*p.Noise2D(float64(step)/50, float64(i)+300)
		up := true
		if onu == ponFaultUnit && fault {
			rx = -31.5 + 0.3*p.Noise1D(float64(step)/10)
			up = false
		}
		wmPonRxDbm.WithLabelValues(onu).Set(rx)
		status := 1.0
		if !up {
			status = 0
		}
		wmPonOnuStatus.WithLabelValues(onu).Set(status)
		unitUp[onu] = up
	}

	// Subscriber links, summed per unit as they go.
	unitDown := map[string]float64{}
	unitUp2 := map[string]float64{}
	var voiceDown, voiceUp float64
	for li, l := range ponLeaves {
		up := unitUp[l.onu]
		// Data bursts; voice trunks stay near their engineered load.
		amp := 0.5
		if l.voice {
			amp = 0.1
		}
		noiseD := 1 + amp*p.Noise2D(float64(step)/80, float64(li)+400)
		noiseU := 1 + amp*p.Noise2D(float64(step)/80, float64(li)+500)
		d := l.down * noiseD
		u := l.up * noiseU
		if !l.voice {
			// Data follows the day.
			d *= day
			u *= day
		}
		d = math.Min(d, l.cap)
		u = math.Min(u, l.cap)
		setPon(l.link, d, u, l.cap, l.cap, up)
		if !up {
			continue
		}
		unitDown[l.onu] += d
		unitUp2[l.onu] += u
		if l.voice {
			voiceDown += d
			voiceUp += u
		}
	}

	// PON branches and the OLT's PON port (shared GPON capacity).
	var trunkDown, trunkUp float64
	for _, b := range ponBranches {
		d := unitDown[b.onu] * gemOverhead
		u := unitUp2[b.onu] * gemOverhead
		setPon(b.link, d, u, gponDown, gponUp, unitUp[b.onu])
		trunkDown += d
		trunkUp += u
	}
	setPon("olt<->splitter", trunkDown, trunkUp, gponDown, gponUp, true)

	// Point-to-point GE units.
	setPon("olt<->vip-ont", unitDown["VIP-ONT"], unitUp2["VIP-ONT"], 1e9, 1e9, unitUp["VIP-ONT"])
	setPon("olt<->curb", unitDown["CURB"], unitUp2["CURB"], 1e9, 1e9, unitUp["CURB"])

	// Uplinks, A = OLT: tx is the subscribers' upstream, rx their downstream.
	allDown := trunkDown/gemOverhead + unitDown["VIP-ONT"] + unitDown["CURB"]
	allUp := trunkUp/gemOverhead + unitUp2["VIP-ONT"] + unitUp2["CURB"]
	dataDown := allDown - voiceDown
	dataUp := allUp - voiceUp
	setPon("olt<->sdh", voiceUp, voiceDown, 155.52e6, 155.52e6, true)
	setPon("olt<->psn", dataUp, dataDown, 1e9, 1e9, true)

	// Beyond the OLT: SDH hands voice to the PSTN and mobile core, the
	// packet network hands data to the Internet and the mobile core.
	setPon("sdh<->pstn", voiceUp*0.4, voiceDown*0.4, 155.52e6, 155.52e6, true)
	setPon("sdh<->plmn-1", voiceUp*0.6, voiceDown*0.6, 155.52e6, 155.52e6, true)
	setPon("psn<->internet", dataUp*0.92, dataDown*0.92, 10e9, 10e9, true)
	setPon("psn<->plmn-2", dataUp*0.08, dataDown*0.08, 1e9, 1e9, true)
}

// servePON returns the PON demo's access-scenario boxes as a background
// picture: dashed boxes that group each scenario, as in the reference
// diagram. The demo now draws them as zones (#530); this stays as the worked
// example of the picture approach (Move With Map on a background SVG).
func servePON(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "image/svg+xml")
	w.Header().Set("Cache-Control", "max-age=3600")
	_, _ = w.Write([]byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1250 870">
  <rect width="1250" height="870" fill="#111217"/>
  <g fill="none" stroke="#5a6273" stroke-width="2" stroke-dasharray="8 6">
    <rect x="40" y="20" width="330" height="220" rx="6"/>
    <rect x="20" y="265" width="330" height="215" rx="6"/>
    <rect x="20" y="505" width="350" height="290" rx="6"/>
    <rect x="400" y="560" width="200" height="235" rx="6"/>
    <rect x="640" y="520" width="300" height="275" rx="6"/>
  </g>
  <g fill="#9aa3b5" font-family="sans-serif" font-size="16" font-weight="600">
    <text x="52" y="42">FTTO</text>
    <text x="32" y="287">Base station access</text>
    <text x="32" y="527">FTTH</text>
    <text x="412" y="582">FTTB</text>
    <text x="652" y="542">FTTC</text>
  </g>
</svg>`))
}
