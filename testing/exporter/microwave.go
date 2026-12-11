package main

// Simulated microwave backhaul for the wireless backhaul demo dashboard
// (#468): a fiber hub site feeding five licensed point-to-point radio hops to
// cell sites. Every hop is named A<->Z with A on the hub side, and each end's
// radio reports what it receives from the other end.
//
// Per hop and receiving end the exporter publishes what a packet microwave
// radio reports: the received signal level (RSL, the radio's RSSI), the
// signal-to-noise ratio (SNR, from the demodulator's MSE), the modulation
// that adaptive modulation (ACM) has picked, the air capacity it gives, and
// the far end's transmit power, which automatic transmit power control (ATPC)
// raises to make up a fade before the modulation has to step down.
//
// Every hour a rain cell crosses the south-east of the network:
//   - minutes 10 to 20: the 80 GHz E-band hop SITE-C<->SITE-D fades by up to
//     42 dB. ATPC makes up the first 5, then the modulation steps down from
//     1024QAM to QPSK, and for about 2 minutes at the peak the hop loses frame
//     sync: status 0, no SNR or modulation, capacity 0;
//   - minutes 12 to 22: the 23 GHz hop HUB<->SITE-C fades by up to 7 dB,
//     which ATPC makes up entirely: only the transmit power shows it;
//   - minutes 16 to 26: the 18 GHz hop TOWER-1<->SITE-B fades by up to 28 dB:
//     RSL falls by 20 dB and the modulation steps down from 4096QAM to 256QAM.
//
// TOWER-1<->SITE-E is misaligned after a storm: its RSL sits 17 dB below plan,
// so it never gets past 256QAM.

import (
	"math"
	"strings"
	"time"

	"github.com/aquilax/go-perlin"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var mwLabels = []string{"link", "device"}

var (
	wmMwRslDbm = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_mw_rsl_dbm",
		Help: "Simulated microwave received signal level (RSSI) at the receiving radio, in dBm.",
	}, mwLabels)
	wmMwSnrDb = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_mw_snr_db",
		Help: "Simulated microwave receiver SNR (MSE) in dB. Absent while the hop has no frame sync.",
	}, mwLabels)
	wmMwModulationQam = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_mw_modulation_qam",
		Help: "Simulated adaptive modulation in use toward the receiving radio, as the QAM order (4 = QPSK, 4096 = 4096QAM). Absent while the hop has no frame sync.",
	}, mwLabels)
	wmMwCapacityMbps = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_mw_capacity_mbps",
		Help: "Simulated microwave air capacity toward the receiving radio at the current modulation, in Mb/s.",
	}, mwLabels)
	wmMwTxDbm = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_mw_tx_dbm",
		Help: "Simulated transmit power (ATPC) of the radio sending to the receiving radio, in dBm.",
	}, mwLabels)
	wmMwLinkStatus = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_mw_link_status",
		Help: "Simulated microwave hop status (1 = frame sync both ways, 0 = unavailable).",
	}, []string{"link"})
)

// The adaptive modulation ladder: QAM order and the SNR (dB) it needs. The
// radio runs the highest step its SNR supports, up to the hop's licensed
// maximum, and below QPSK's SNR it loses frame sync.
var mwLadder = []struct {
	order float64
	snr   float64
}{
	{4096, 38}, {2048, 35}, {1024, 32}, {512, 29}, {256, 26}, {128, 23}, {64, 20}, {32, 17}, {16, 14}, {4, 9},
}

// One radio hop. rslAZ is the planned RSL at Z (what A sends) in clear sky,
// rslZA the RSL at A. Channel width sets the noise floor and the symbol rate.
type mwHop struct {
	a, z      string
	channel   float64 // Hz
	maxOrder  float64 // licensed top modulation
	rslAZ     float64
	rslZA     float64
	tx        float64 // nominal transmit power, dBm
	atpc      float64 // dB of ATPC headroom above it
	fade      float64 // peak rain attenuation, dB
	fadeStart time.Duration
	fadeWidth time.Duration
}

var mwHops = []mwHop{
	// 11 GHz, 23 km: the long hop to the hub tower.
	{"HUB", "TOWER-1", 56e6, 4096, -46.0, -46.8, 18, 6, 0, 0, 0},
	// 18 GHz, 9 km.
	{"TOWER-1", "SITE-B", 56e6, 4096, -42.0, -42.6, 15, 8, 28, 16 * time.Minute, 10 * time.Minute},
	// 15 GHz, 12 km, misaligned: planned for about -46 dBm.
	{"TOWER-1", "SITE-E", 56e6, 4096, -63.2, -62.5, 16, 6, 0, 0, 0},
	// 23 GHz, 5 km.
	{"HUB", "SITE-C", 56e6, 4096, -40.5, -41.0, 12, 8, 7, 12 * time.Minute, 10 * time.Minute},
	// 80 GHz E-band, 2.8 km, 500 MHz channel.
	{"SITE-C", "SITE-D", 500e6, 1024, -38.0, -38.5, 10, 5, 42, 10 * time.Minute, 10 * time.Minute},
}

const mwPeriod = time.Hour

// The noise floor of a receiver: kTB plus a 6 dB noise figure. Radio
// impairments cap the SNR at 44 dB however strong the signal.
func mwNoiseFloor(channel float64) float64 { return -174 + 10*math.Log10(channel) + 6 }

const mwSnrCap = 44.0

// rainFade is the attenuation of a hop at this phase of the hour: a smooth
// rise and fall (half a sine) over the rain cell's passage.
func rainFade(h mwHop, phase time.Duration) float64 {
	if h.fade == 0 || phase < h.fadeStart || phase >= h.fadeStart+h.fadeWidth {
		return 0
	}
	x := float64(phase-h.fadeStart) / float64(h.fadeWidth)
	return h.fade * math.Sin(math.Pi*x)
}

func simulateMicrowave(p *perlin.Perlin, step int, now time.Time) {
	phase := time.Duration(now.UnixMilli()%mwPeriod.Milliseconds()) * time.Millisecond

	for hi, h := range mwHops {
		link := strings.ToLower(h.a) + "<->" + strings.ToLower(h.z)
		fade := rainFade(h, phase)
		// ATPC makes up the fade until it runs out of headroom.
		boost := math.Min(fade, h.atpc)
		up := true
		type rx struct {
			device string
			rsl    float64
		}
		for i, r := range []rx{{h.z, h.rslAZ}, {h.a, h.rslZA}} {
			seed := float64(hi*2+i) + 800
			// Clear-sky scintillation: a few tenths of a dB.
			rsl := r.rsl - fade + boost + 0.4*p.Noise2D(float64(step)/25, seed)
			tx := h.tx + boost + 0.05*p.Noise2D(float64(step)/60, seed+50)
			snr := math.Min(mwSnrCap, rsl-mwNoiseFloor(h.channel)) + 0.5*p.Noise2D(float64(step)/20, seed+100)
			order := 0.0
			for _, m := range mwLadder {
				if m.order <= h.maxOrder && snr >= m.snr {
					order = m.order
					break
				}
			}
			wmMwRslDbm.WithLabelValues(link, r.device).Set(rsl)
			wmMwTxDbm.WithLabelValues(link, r.device).Set(tx)
			if order == 0 {
				// No frame sync: the RSSI detector still reads, the demodulator
				// has nothing to measure.
				up = false
				wmMwSnrDb.DeleteLabelValues(link, r.device)
				wmMwModulationQam.DeleteLabelValues(link, r.device)
				wmMwCapacityMbps.WithLabelValues(link, r.device).Set(0)
				continue
			}
			// Symbols per second about 0.85 of the channel width, and about 88 %
			// of the raw bits left after FEC and framing.
			capacity := math.Log2(order) * 0.85 * h.channel * 0.88 / 1e6
			wmMwSnrDb.WithLabelValues(link, r.device).Set(snr)
			wmMwModulationQam.WithLabelValues(link, r.device).Set(order)
			wmMwCapacityMbps.WithLabelValues(link, r.device).Set(capacity)
		}
		status := 1.0
		if !up {
			status = 0
		}
		wmMwLinkStatus.WithLabelValues(link).Set(status)
	}
}
