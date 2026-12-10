package main

// Simulated DWDM transport ring for the DWDM demo dashboard (#468): six
// ROADMs in a ring, with in-line amplifier (ILA) huts on the three longest
// hauls. Every fiber span (ROADM or ILA to the next site) is a link named
// A<->Z clockwise; direction "a-z" is the light A sends to Z (measured at Z)
// and "z-a" the light Z sends back to A (measured at A).
//
// Per span and direction the exporter publishes what a line system reports:
// the per-channel launch power at the sending amplifier, the per-channel
// receive power at the next amplifier's input, the span loss between them
// (Tx at A minus Rx at Z), and the OSNR, pre-FEC BER and Q-factor of a
// reference channel received over the span.
//
// Two faults repeat every hour, on fixed minutes of the hour:
//   - roadm-2<->roadm-3 degrades in the a-z fiber only (a bend or a dirty
//     connector, compressed from weeks into 50 minutes): its loss climbs from
//     17.5 to 28 dB, then the fiber is repaired and it drops back;
//   - roadm-6<->roadm-1 is cut for 3 minutes: both fibers lose signal, the
//     span status goes to 0, the receivers read their -40 dBm floor, and the
//     loss, OSNR, BER and Q series disappear (no light, no reading).

import (
	"math"
	"time"

	"github.com/aquilax/go-perlin"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var (
	wmDwdmTxDbm = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_dwdm_tx_dbm",
		Help: "Simulated DWDM per-channel launch power at the sending end of a span, in dBm.",
	}, []string{"span", "direction"})
	wmDwdmRxDbm = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_dwdm_rx_dbm",
		Help: "Simulated DWDM per-channel receive power at the receiving end of a span, in dBm (-40 = receiver floor, no light).",
	}, []string{"span", "direction"})
	wmDwdmSpanLossDb = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_dwdm_span_loss_db",
		Help: "Simulated DWDM span loss (Tx at the sending end minus Rx at the receiving end), in dB. Absent during loss of signal.",
	}, []string{"span", "direction"})
	wmDwdmOsnrDb = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_dwdm_osnr_db",
		Help: "Simulated OSNR (0.1 nm) of the reference channel received over the span, in dB. Absent during loss of signal.",
	}, []string{"span", "direction"})
	wmDwdmPreFecBer = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_dwdm_prefec_ber",
		Help: "Simulated pre-FEC bit error rate of the reference channel received over the span. Absent during loss of signal.",
	}, []string{"span", "direction"})
	wmDwdmQDb = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_dwdm_q_db",
		Help: "Simulated Q-factor of the reference channel received over the span, in dB. Absent during loss of signal.",
	}, []string{"span", "direction"})
	wmDwdmSpanStatus = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_dwdm_span_status",
		Help: "Simulated DWDM span status (1 = light on both fibers, 0 = loss of signal).",
	}, []string{"span"})
)

// One fiber span: its nominal loss in each direction (the two fibers of a
// pair never measure quite the same), the launch power per channel, and the
// reference channel's OSNR at nominal loss.
type dwdmSpan struct {
	name   string
	lossAZ float64
	lossZA float64
	launch float64
	osnr   float64
}

var dwdmSpans = []dwdmSpan{
	{"roadm-1<->ila-1", 21.0, 21.4, 2.5, 24.5},
	{"ila-1<->roadm-2", 19.5, 19.2, 3.0, 23.8},
	{"roadm-2<->roadm-3", 17.5, 17.8, 2.5, 26.0},
	{"roadm-3<->ila-2", 22.5, 22.1, 3.0, 23.0},
	{"ila-2<->roadm-4", 20.0, 20.3, 2.5, 22.6},
	{"roadm-4<->roadm-5", 16.0, 16.4, 2.0, 27.5},
	{"roadm-5<->ila-3", 23.5, 23.0, 3.5, 22.0},
	{"ila-3<->roadm-6", 18.5, 18.9, 3.0, 23.4},
	{"roadm-6<->roadm-1", 15.5, 15.2, 2.0, 28.0},
}

const dwdmPeriod = time.Hour

// The degrading fiber: 50 minutes of slow drift, then 10 minutes repaired.
const dwdmDegradeSpan = "roadm-2<->roadm-3"
const dwdmDegradeRamp = 50 * time.Minute
const dwdmDegradeBy = 10.5 // dB of extra loss at the end of the ramp

// The fiber cut: minutes 20 to 23 of every hour.
const dwdmCutSpan = "roadm-6<->roadm-1"
const dwdmCutStart = 20 * time.Minute
const dwdmCutWidth = 3 * time.Minute

// A receiver's floor: what it reports with no light at all.
const dwdmRxFloor = -40.0

// berFromQ converts a Q-factor in dB to the bit error rate it implies for
// on-off keying with Gaussian noise: BER = erfc(Q / sqrt 2) / 2.
func berFromQ(qDb float64) float64 {
	q := math.Pow(10, qDb/20)
	return 0.5 * math.Erfc(q/math.Sqrt2)
}

func simulateDWDM(p *perlin.Perlin, step int, now time.Time) {
	phase := time.Duration(now.UnixMilli()%dwdmPeriod.Milliseconds()) * time.Millisecond
	cut := phase >= dwdmCutStart && phase < dwdmCutStart+dwdmCutWidth
	extra := 0.0
	if phase < dwdmDegradeRamp {
		extra = dwdmDegradeBy * float64(phase) / float64(dwdmDegradeRamp)
	}

	for si, s := range dwdmSpans {
		los := s.name == dwdmCutSpan && cut
		status := 1.0
		if los {
			status = 0
		}
		wmDwdmSpanStatus.WithLabelValues(s.name).Set(status)

		for di, dir := range []string{"a-z", "z-a"} {
			seed := float64(si*2+di) + 600
			loss := s.lossAZ
			if dir == "z-a" {
				loss = s.lossZA
			}
			added := 0.0
			if s.name == dwdmDegradeSpan && dir == "a-z" {
				added = extra
			}
			loss += added + 0.15*p.Noise2D(float64(step)/40, seed)
			tx := s.launch + 0.1*p.Noise2D(float64(step)/60, seed+50)
			wmDwdmTxDbm.WithLabelValues(s.name, dir).Set(tx)

			if los {
				// No light: the receiver reads its floor, and nothing that
				// needs a signal (loss, OSNR, BER, Q) can be measured.
				wmDwdmRxDbm.WithLabelValues(s.name, dir).Set(dwdmRxFloor + 0.2*p.Noise1D(float64(step)/10+seed))
				wmDwdmSpanLossDb.DeleteLabelValues(s.name, dir)
				wmDwdmOsnrDb.DeleteLabelValues(s.name, dir)
				wmDwdmPreFecBer.DeleteLabelValues(s.name, dir)
				wmDwdmQDb.DeleteLabelValues(s.name, dir)
				continue
			}

			rx := tx - loss
			// Every dB of extra loss costs the next amplifier most of a dB of OSNR.
			osnr := s.osnr - 0.8*added + 0.3*p.Noise2D(float64(step)/50, seed+100)
			// The demo's transponders: Q (dB) tracks OSNR, about 6 dB at 15 dB
			// OSNR and 12 dB at 30 dB.
			q := 0.4*osnr + 0.1*p.Noise2D(float64(step)/30, seed+150)
			wmDwdmRxDbm.WithLabelValues(s.name, dir).Set(rx)
			wmDwdmSpanLossDb.WithLabelValues(s.name, dir).Set(tx - rx)
			wmDwdmOsnrDb.WithLabelValues(s.name, dir).Set(osnr)
			wmDwdmQDb.WithLabelValues(s.name, dir).Set(q)
			wmDwdmPreFecBer.WithLabelValues(s.name, dir).Set(berFromQ(q))
		}
	}
}
