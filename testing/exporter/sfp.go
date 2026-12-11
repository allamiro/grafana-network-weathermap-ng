package main

// Simulated data-center and campus optics for the SFP DOM demo dashboard
// (#468). Two core switches uplink three top-of-rack leaves over 10GBASE-SR
// multimode fiber and reach two campus buildings and a disaster-recovery site
// over single-mode 10GBASE-LR, -ER and -ZR optics. Every link is named A<->Z
// with A on the core side.
//
// Per transceiver the exporter publishes what its digital optical monitoring
// (DOM, SFF-8472) reports: receive and transmit power, laser bias current and
// module temperature, plus the module's own low-warning and low-alarm
// thresholds for receive power. The low-warning threshold sits at the optic's
// rated receiver sensitivity, so Rx minus that threshold is the margin left,
// on one scale for every optic type.
//
// The MLAG peer link between LEAF-1 and LEAF-2 is a passive copper DAC: it
// has no DOM, so nothing is published for it (the map shows n/a).
//
// Three events repeat every hour, on fixed minutes of the hour:
//   - core-2<->bldg-b: a contaminated connector at BLDG-B. The light CORE-2
//     sends loses up to 8.2 dB more over 45 minutes, taking BLDG-B's receive
//     power below the ER optic's low-warning threshold (but not its alarm);
//     then the connector is cleaned and it recovers;
//   - core-2<->leaf-3: the fiber is pulled during patch-panel work for 2
//     minutes from minute 40. Both receivers read their -40 dBm floor, below
//     the low-alarm threshold;
//   - LEAF-2: a top-of-rack fan fails. Its optics warm from about 38 to 72 °C
//     over 40 minutes (past the usual 70 °C warning), their laser bias rises
//     to hold the output power, and they cool down once the fan is replaced.

import (
	"strings"
	"time"

	"github.com/aquilax/go-perlin"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var sfpLabels = []string{"link", "device", "interface", "optic"}

var (
	wmSfpRxDbm = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sfp_rx_dbm",
		Help: "Simulated SFP DOM receive power in dBm (-40 = receiver floor, no light).",
	}, sfpLabels)
	wmSfpTxDbm = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sfp_tx_dbm",
		Help: "Simulated SFP DOM transmit power in dBm.",
	}, sfpLabels)
	wmSfpBiasMa = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sfp_bias_ma",
		Help: "Simulated SFP DOM laser bias current in mA.",
	}, sfpLabels)
	wmSfpTempC = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sfp_temp_c",
		Help: "Simulated SFP DOM module temperature in degrees Celsius.",
	}, sfpLabels)
	wmSfpRxLowWarnDbm = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sfp_rx_low_warn_dbm",
		Help: "Simulated SFP DOM receive power low-warning threshold in dBm (the optic's rated sensitivity).",
	}, sfpLabels)
	wmSfpRxLowAlarmDbm = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "wm_sfp_rx_low_alarm_dbm",
		Help: "Simulated SFP DOM receive power low-alarm threshold in dBm.",
	}, sfpLabels)
)

// An optic type: its nominal launch power, laser bias and temperature, and
// the receive power thresholds its DOM carries. The low warning is the IEEE
// 802.3ae receiver sensitivity (ZR is not an IEEE type; -24 dBm is the usual
// vendor figure), and the low alarm sits 4 dB below it.
type sfpOptic struct {
	name    string
	tx      float64
	bias    float64
	temp    float64
	rxWarn  float64
	rxAlarm float64
}

var (
	optic10gSR = sfpOptic{"10GBASE-SR", -2.5, 7.0, 38, -11.1, -15.1}
	optic10gLR = sfpOptic{"10GBASE-LR", -1.0, 35, 40, -14.4, -18.4}
	optic10gER = sfpOptic{"10GBASE-ER", 1.5, 55, 45, -15.8, -19.8}
	optic10gZR = sfpOptic{"10GBASE-ZR", 2.5, 70, 47, -24.0, -28.0}
)

// One fiber link: the two ends (device, interface) and the loss of each
// fiber, A to Z and Z to A (the two fibers of a pair never measure quite the same).
type sfpLink struct {
	a, aIf string
	z, zIf string
	optic  sfpOptic
	lossAZ float64
	lossZA float64
}

func (l sfpLink) name() string { return sfpID(l.a) + "<->" + sfpID(l.z) }

var sfpLinks = []sfpLink{
	// Leaf uplinks over OM4 through two patch panels.
	{"CORE-1", "Ethernet1/1", "LEAF-1", "Ethernet1/49", optic10gSR, 1.6, 1.8},
	{"CORE-1", "Ethernet1/2", "LEAF-2", "Ethernet1/49", optic10gSR, 1.9, 1.7},
	// Old patch cords: a thin but steady margin.
	{"CORE-1", "Ethernet1/3", "LEAF-3", "Ethernet1/49", optic10gSR, 6.3, 6.0},
	{"CORE-2", "Ethernet1/1", "LEAF-1", "Ethernet1/50", optic10gSR, 1.7, 1.5},
	{"CORE-2", "Ethernet1/2", "LEAF-2", "Ethernet1/50", optic10gSR, 2.0, 2.2},
	{"CORE-2", "Ethernet1/3", "LEAF-3", "Ethernet1/50", optic10gSR, 1.8, 2.0},
	// Campus and DR: 6 km, 38 km and 72 km of single-mode fiber.
	{"CORE-1", "Ethernet1/47", "BLDG-A", "Ethernet1/1", optic10gLR, 3.3, 3.5},
	{"CORE-2", "Ethernet1/47", "BLDG-B", "Ethernet1/1", optic10gER, 10.8, 11.0},
	{"CORE-1", "Ethernet1/48", "DR-SITE", "Ethernet1/1", optic10gZR, 17.5, 17.9},
}

func sfpID(device string) string { return strings.ToLower(device) }

const sfpPeriod = time.Hour

// The contaminated connector: 45 minutes of growing loss, then cleaned.
const sfpDirtyLink = "core-2<->bldg-b"
const sfpDirtyRamp = 45 * time.Minute
const sfpDirtyBy = 8.2 // dB of extra loss at the end of the ramp

// The pulled fiber: minutes 40 to 42 of every hour.
const sfpLosLink = "core-2<->leaf-3"
const sfpLosStart = 40 * time.Minute
const sfpLosWidth = 2 * time.Minute

// The failed fan: 40 minutes warming up, then 20 minutes cooling down.
const sfpHotDevice = "LEAF-2"
const sfpHotRise = 40 * time.Minute
const sfpHotBy = 34.0 // degrees C above normal at the peak

const sfpRxFloor = -40.0

func simulateSFP(p *perlin.Perlin, step int, now time.Time) {
	phase := time.Duration(now.UnixMilli()%sfpPeriod.Milliseconds()) * time.Millisecond
	los := phase >= sfpLosStart && phase < sfpLosStart+sfpLosWidth
	dirty := 0.0
	if phase < sfpDirtyRamp {
		dirty = sfpDirtyBy * float64(phase) / float64(sfpDirtyRamp)
	}
	var hot float64
	if phase < sfpHotRise {
		hot = sfpHotBy * float64(phase) / float64(sfpHotRise)
	} else {
		hot = sfpHotBy * float64(sfpPeriod-phase) / float64(sfpPeriod-sfpHotRise)
	}

	for li, l := range sfpLinks {
		link := l.name()
		o := l.optic
		type end struct {
			device, iface string
			seed          float64
		}
		ends := []end{{l.a, l.aIf, float64(li*2) + 700}, {l.z, l.zIf, float64(li*2) + 701}}

		// Each end's module first: temperature, bias and launch power.
		tx := make([]float64, 2)
		for i, e := range ends {
			temp := o.temp + 1.5*p.Noise2D(float64(step)/90, e.seed)
			if e.device == sfpHotDevice {
				temp += hot
			}
			warm := temp - o.temp
			// The laser's bias control holds the output power as it warms, and
			// does not quite manage: bias up about 1.5 % per degree, power down
			// 0.02 dB per degree.
			bias := o.bias*(1+0.015*warm) + 0.02*o.bias*p.Noise2D(float64(step)/40, e.seed+50)
			tx[i] = o.tx - 0.02*warm + 0.05*p.Noise2D(float64(step)/60, e.seed+100)
			labels := []string{link, e.device, e.iface, o.name}
			wmSfpTempC.WithLabelValues(labels...).Set(temp)
			wmSfpBiasMa.WithLabelValues(labels...).Set(bias)
			wmSfpTxDbm.WithLabelValues(labels...).Set(tx[i])
			wmSfpRxLowWarnDbm.WithLabelValues(labels...).Set(o.rxWarn)
			wmSfpRxLowAlarmDbm.WithLabelValues(labels...).Set(o.rxAlarm)
		}

		// Then what each end receives from the other.
		for i, e := range ends {
			loss := l.lossZA // A receives what Z sent
			if i == 1 {
				loss = l.lossAZ
				if link == sfpDirtyLink {
					loss += dirty
				}
			}
			rx := tx[1-i] - loss + 0.1*p.Noise2D(float64(step)/30, e.seed+150)
			if link == sfpLosLink && los {
				rx = sfpRxFloor + 0.2*p.Noise1D(float64(step)/10+e.seed)
			}
			wmSfpRxDbm.WithLabelValues(link, e.device, e.iface, o.name).Set(rx)
		}
	}
}
