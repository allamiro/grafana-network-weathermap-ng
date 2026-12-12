'use strict';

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

const { MINUTE, HOUR, ns } = require('./common');

const sfpLabels = ['link', 'device', 'interface', 'optic'];

// An optic type: its nominal launch power, laser bias and temperature, and
// the receive power thresholds its DOM carries. The low warning is the IEEE
// 802.3ae receiver sensitivity (ZR is not an IEEE type; -24 dBm is the usual
// vendor figure), and the low alarm sits 4 dB below it.
const optic = (name, tx, bias, temp, rxWarn, rxAlarm) => ({ name, tx, bias, temp, rxWarn, rxAlarm });
const optic10gSR = optic('10GBASE-SR', -2.5, 7.0, 38, -11.1, -15.1);
const optic10gLR = optic('10GBASE-LR', -1.0, 35, 40, -14.4, -18.4);
const optic10gER = optic('10GBASE-ER', 1.5, 55, 45, -15.8, -19.8);
const optic10gZR = optic('10GBASE-ZR', 2.5, 70, 47, -24.0, -28.0);

// One fiber link: the two ends (device, interface) and the loss of each
// fiber, A to Z and Z to A (the two fibers of a pair never measure quite the same).
const link = (a, aIf, z, zIf, o, lossAZ, lossZA) => ({ a, aIf, z, zIf, optic: o, lossAZ, lossZA });
const sfpLinks = [
  // Leaf uplinks over OM4 through two patch panels.
  link('CORE-1', 'Ethernet1/1', 'LEAF-1', 'Ethernet1/49', optic10gSR, 1.6, 1.8),
  link('CORE-1', 'Ethernet1/2', 'LEAF-2', 'Ethernet1/49', optic10gSR, 1.9, 1.7),
  // Old patch cords: a thin but steady margin.
  link('CORE-1', 'Ethernet1/3', 'LEAF-3', 'Ethernet1/49', optic10gSR, 6.3, 6.0),
  link('CORE-2', 'Ethernet1/1', 'LEAF-1', 'Ethernet1/50', optic10gSR, 1.7, 1.5),
  link('CORE-2', 'Ethernet1/2', 'LEAF-2', 'Ethernet1/50', optic10gSR, 2.0, 2.2),
  link('CORE-2', 'Ethernet1/3', 'LEAF-3', 'Ethernet1/50', optic10gSR, 1.8, 2.0),
  // Campus and DR: 6 km, 38 km and 72 km of single-mode fiber.
  link('CORE-1', 'Ethernet1/47', 'BLDG-A', 'Ethernet1/1', optic10gLR, 3.3, 3.5),
  link('CORE-2', 'Ethernet1/47', 'BLDG-B', 'Ethernet1/1', optic10gER, 10.8, 11.0),
  link('CORE-1', 'Ethernet1/48', 'DR-SITE', 'Ethernet1/1', optic10gZR, 17.5, 17.9),
];

const sfpID = (device) => device.toLowerCase();

const sfpPeriod = HOUR;

// The contaminated connector: 45 minutes of growing loss, then cleaned.
const sfpDirtyLink = 'core-2<->bldg-b';
const sfpDirtyRamp = 45 * MINUTE;
const sfpDirtyBy = 8.2; // dB of extra loss at the end of the ramp

// The pulled fiber: minutes 40 to 42 of every hour.
const sfpLosLink = 'core-2<->leaf-3';
const sfpLosStart = 40 * MINUTE;
const sfpLosWidth = 2 * MINUTE;

// The failed fan: 40 minutes warming up, then 20 minutes cooling down.
const sfpHotDevice = 'LEAF-2';
const sfpHotRise = 40 * MINUTE;
const sfpHotBy = 34.0; // degrees C above normal at the peak

const sfpRxFloor = -40.0;

function register(reg) {
  const rxDbm = reg.gaugeVec(
    'wm_sfp_rx_dbm',
    'Simulated SFP DOM receive power in dBm (-40 = receiver floor, no light).',
    sfpLabels
  );
  const txDbm = reg.gaugeVec('wm_sfp_tx_dbm', 'Simulated SFP DOM transmit power in dBm.', sfpLabels);
  const biasMa = reg.gaugeVec('wm_sfp_bias_ma', 'Simulated SFP DOM laser bias current in mA.', sfpLabels);
  const tempC = reg.gaugeVec('wm_sfp_temp_c', 'Simulated SFP DOM module temperature in degrees Celsius.', sfpLabels);
  const rxLowWarnDbm = reg.gaugeVec(
    'wm_sfp_rx_low_warn_dbm',
    "Simulated SFP DOM receive power low-warning threshold in dBm (the optic's rated sensitivity).",
    sfpLabels
  );
  const rxLowAlarmDbm = reg.gaugeVec(
    'wm_sfp_rx_low_alarm_dbm',
    'Simulated SFP DOM receive power low-alarm threshold in dBm.',
    sfpLabels
  );

  return function simulateSFP(p, step, nowMs) {
    const phase = nowMs % sfpPeriod;
    const los = phase >= sfpLosStart && phase < sfpLosStart + sfpLosWidth;
    // The ramps scale nanosecond counts, as Go's time.Duration does: 8.2 times
    // a count of nanoseconds rounds differently from 8.2 times milliseconds.
    let dirty = 0;
    if (phase < sfpDirtyRamp) {
      dirty = (sfpDirtyBy * ns(phase)) / ns(sfpDirtyRamp);
    }
    let hot;
    if (phase < sfpHotRise) {
      hot = (sfpHotBy * ns(phase)) / ns(sfpHotRise);
    } else {
      hot = (sfpHotBy * ns(sfpPeriod - phase)) / ns(sfpPeriod - sfpHotRise);
    }

    sfpLinks.forEach((l, li) => {
      const name = sfpID(l.a) + '<->' + sfpID(l.z);
      const o = l.optic;
      const ends = [
        { device: l.a, iface: l.aIf, seed: li * 2 + 700 },
        { device: l.z, iface: l.zIf, seed: li * 2 + 701 },
      ];

      // Each end's module first: temperature, bias and launch power.
      const tx = [0, 0];
      ends.forEach((e, i) => {
        let temp = o.temp + 1.5 * p.noise2D(step / 90, e.seed);
        if (e.device === sfpHotDevice) {
          temp += hot;
        }
        const warm = temp - o.temp;
        // The laser's bias control holds the output power as it warms, and
        // does not quite manage: bias up about 1.5 % per degree, power down
        // 0.02 dB per degree.
        const bias = o.bias * (1 + 0.015 * warm) + 0.02 * o.bias * p.noise2D(step / 40, e.seed + 50);
        tx[i] = o.tx - 0.02 * warm + 0.05 * p.noise2D(step / 60, e.seed + 100);
        const labels = [name, e.device, e.iface, o.name];
        tempC.set(labels, temp);
        biasMa.set(labels, bias);
        txDbm.set(labels, tx[i]);
        rxLowWarnDbm.set(labels, o.rxWarn);
        rxLowAlarmDbm.set(labels, o.rxAlarm);
      });

      // Then what each end receives from the other.
      ends.forEach((e, i) => {
        let loss = l.lossZA; // A receives what Z sent
        if (i === 1) {
          loss = l.lossAZ;
          if (name === sfpDirtyLink) {
            loss += dirty;
          }
        }
        let rx = tx[1 - i] - loss + 0.1 * p.noise2D(step / 30, e.seed + 150);
        if (name === sfpLosLink && los) {
          rx = sfpRxFloor + 0.2 * p.noise1D(step / 10 + e.seed);
        }
        rxDbm.set([name, e.device, e.iface, o.name], rx);
      });
    });
  };
}

module.exports = { register };
