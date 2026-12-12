'use strict';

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

const gm = require('../lib/gomath');
const { MINUTE, HOUR, ns } = require('./common');

// One fiber span: its nominal loss in each direction (the two fibers of a
// pair never measure quite the same), the launch power per channel, and the
// reference channel's OSNR at nominal loss.
const dwdmSpans = [
  { name: 'roadm-1<->ila-1', lossAZ: 21.0, lossZA: 21.4, launch: 2.5, osnr: 24.5 },
  { name: 'ila-1<->roadm-2', lossAZ: 19.5, lossZA: 19.2, launch: 3.0, osnr: 23.8 },
  { name: 'roadm-2<->roadm-3', lossAZ: 17.5, lossZA: 17.8, launch: 2.5, osnr: 26.0 },
  { name: 'roadm-3<->ila-2', lossAZ: 22.5, lossZA: 22.1, launch: 3.0, osnr: 23.0 },
  { name: 'ila-2<->roadm-4', lossAZ: 20.0, lossZA: 20.3, launch: 2.5, osnr: 22.6 },
  { name: 'roadm-4<->roadm-5', lossAZ: 16.0, lossZA: 16.4, launch: 2.0, osnr: 27.5 },
  { name: 'roadm-5<->ila-3', lossAZ: 23.5, lossZA: 23.0, launch: 3.5, osnr: 22.0 },
  { name: 'ila-3<->roadm-6', lossAZ: 18.5, lossZA: 18.9, launch: 3.0, osnr: 23.4 },
  { name: 'roadm-6<->roadm-1', lossAZ: 15.5, lossZA: 15.2, launch: 2.0, osnr: 28.0 },
];

const dwdmPeriod = HOUR;

// The degrading fiber: 50 minutes of slow drift, then 10 minutes repaired.
const dwdmDegradeSpan = 'roadm-2<->roadm-3';
const dwdmDegradeRamp = 50 * MINUTE;
const dwdmDegradeBy = 10.5; // dB of extra loss at the end of the ramp

// The fiber cut: minutes 20 to 23 of every hour.
const dwdmCutSpan = 'roadm-6<->roadm-1';
const dwdmCutStart = 20 * MINUTE;
const dwdmCutWidth = 3 * MINUTE;

// A receiver's floor: what it reports with no light at all.
const dwdmRxFloor = -40.0;

// berFromQ converts a Q-factor in dB to the bit error rate it implies for
// on-off keying with Gaussian noise: BER = erfc(Q / sqrt 2) / 2.
function berFromQ(qDb) {
  const q = gm.pow(10, qDb / 20);
  return 0.5 * gm.erfc(q / Math.SQRT2);
}

function register(reg) {
  const sd = ['span', 'direction'];
  const txDbm = reg.gaugeVec(
    'wm_dwdm_tx_dbm',
    'Simulated DWDM per-channel launch power at the sending end of a span, in dBm.',
    sd
  );
  const rxDbm = reg.gaugeVec(
    'wm_dwdm_rx_dbm',
    'Simulated DWDM per-channel receive power at the receiving end of a span, in dBm (-40 = receiver floor, no light).',
    sd
  );
  const spanLossDb = reg.gaugeVec(
    'wm_dwdm_span_loss_db',
    'Simulated DWDM span loss (Tx at the sending end minus Rx at the receiving end), in dB. Absent during loss of signal.',
    sd
  );
  const osnrDb = reg.gaugeVec(
    'wm_dwdm_osnr_db',
    'Simulated OSNR (0.1 nm) of the reference channel received over the span, in dB. Absent during loss of signal.',
    sd
  );
  const preFecBer = reg.gaugeVec(
    'wm_dwdm_prefec_ber',
    'Simulated pre-FEC bit error rate of the reference channel received over the span. Absent during loss of signal.',
    sd
  );
  const qDb = reg.gaugeVec(
    'wm_dwdm_q_db',
    'Simulated Q-factor of the reference channel received over the span, in dB. Absent during loss of signal.',
    sd
  );
  const spanStatus = reg.gaugeVec(
    'wm_dwdm_span_status',
    'Simulated DWDM span status (1 = light on both fibers, 0 = loss of signal).',
    ['span']
  );

  return function simulateDWDM(p, step, nowMs) {
    const phase = nowMs % dwdmPeriod;
    const cut = phase >= dwdmCutStart && phase < dwdmCutStart + dwdmCutWidth;
    let extra = 0;
    if (phase < dwdmDegradeRamp) {
      extra = (dwdmDegradeBy * ns(phase)) / ns(dwdmDegradeRamp);
    }

    dwdmSpans.forEach((s, si) => {
      const los = s.name === dwdmCutSpan && cut;
      spanStatus.set([s.name], los ? 0 : 1);

      ['a-z', 'z-a'].forEach((dir, di) => {
        const seed = si * 2 + di + 600;
        let loss = dir === 'z-a' ? s.lossZA : s.lossAZ;
        const added = s.name === dwdmDegradeSpan && dir === 'a-z' ? extra : 0;
        loss += added + 0.15 * p.noise2D(step / 40, seed);
        const tx = s.launch + 0.1 * p.noise2D(step / 60, seed + 50);
        txDbm.set([s.name, dir], tx);

        if (los) {
          // No light: the receiver reads its floor, and nothing that
          // needs a signal (loss, OSNR, BER, Q) can be measured.
          rxDbm.set([s.name, dir], dwdmRxFloor + 0.2 * p.noise1D(step / 10 + seed));
          spanLossDb.delete([s.name, dir]);
          osnrDb.delete([s.name, dir]);
          preFecBer.delete([s.name, dir]);
          qDb.delete([s.name, dir]);
          return;
        }

        const rx = tx - loss;
        // Every dB of extra loss costs the next amplifier most of a dB of OSNR.
        const osnr = s.osnr - 0.8 * added + 0.3 * p.noise2D(step / 50, seed + 100);
        // The demo's transponders: Q (dB) tracks OSNR, about 6 dB at 15 dB
        // OSNR and 12 dB at 30 dB.
        const q = 0.4 * osnr + 0.1 * p.noise2D(step / 30, seed + 150);
        rxDbm.set([s.name, dir], rx);
        spanLossDb.set([s.name, dir], tx - rx);
        osnrDb.set([s.name, dir], osnr);
        qDb.set([s.name, dir], q);
        preFecBer.set([s.name, dir], berFromQ(q));
      });
    });
  };
}

module.exports = { register };
