'use strict';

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

const gm = require('../lib/gomath');
const { SECOND, MINUTE, diurnal, inWindow } = require('./common');

// A subscriber-side link: steady-state downstream and upstream rates in bps,
// before the diurnal cycle and noise are applied. onu is the unit it hangs
// off; voice marks TDM voice, carried to the PSTN/PLMN over SDH.
const ponLeaves = [
  // FTTO: a business on a single business unit.
  { link: 'sbu<->router', onu: 'SBU', down: 60e6, up: 20e6, cap: 1e9 },
  { link: 'sbu<->pbx', onu: 'SBU', down: 1.5e6, up: 1.5e6, cap: 100e6, voice: true },
  { link: 'sbu<->switch', onu: 'SBU', down: 40e6, up: 15e6, cap: 1e9 },
  // Base-station backhaul: E1s from a 2G BTS and a 3G NodeB to the CBU.
  { link: 'cbu<->bts', onu: 'CBU', down: 1.0e6, up: 1.0e6, cap: 2.048e6, voice: true },
  { link: 'cbu<->nodeb', onu: 'CBU', down: 1.2e6, up: 1.1e6, cap: 2.048e6, voice: true },
  // FTTH: a home ONT with a PC, a phone and an IPTV set-top box.
  { link: 'ont<->pc', onu: 'ONT-H', down: 90e6, up: 12e6, cap: 1e9 },
  { link: 'ont<->phone', onu: 'ONT-H', down: 0.1e6, up: 0.1e6, cap: 100e6 },
  { link: 'ont<->stb', onu: 'ONT-H', down: 12e6, up: 0.2e6, cap: 100e6 },
  // FTTB: a multi-dwelling unit in the basement of an apartment building.
  { link: 'mxu<->building', onu: 'MXU', down: 160e6, up: 45e6, cap: 1e9 },
  // FTTC: a curb unit with VDSL2 drops to two houses.
  { link: 'curb<->home-1', onu: 'CURB', down: 30e6, up: 6e6, cap: 100e6 },
  { link: 'curb<->home-2', onu: 'CURB', down: 20e6, up: 4e6, cap: 100e6 },
  // VIP: a business campus on a dedicated GE ONT.
  { link: 'vip-ont<->vip', onu: 'VIP-ONT', down: 110e6, up: 35e6, cap: 1e9 },
];

// The units behind the splitter share the OLT's GPON port; the VIP ONT and
// the curb unit have their own GE links from the OLT.
const ponBranches = [
  { link: 'splitter<->sbu', onu: 'SBU' },
  { link: 'splitter<->cbu', onu: 'CBU' },
  { link: 'splitter<->ont', onu: 'ONT-H' },
  { link: 'splitter<->mxu', onu: 'MXU' },
];

// Every unit with optics, and its typical receive power. GPON class B+
// optics work down to about -28 dBm; the point-to-point GE optics (VIP,
// curb) run much hotter. The one list every unit's series come from.
const ponUnits = [
  { name: 'SBU', rx: -19.5 },
  { name: 'CBU', rx: -21.2 },
  { name: 'ONT-H', rx: -23.8 },
  { name: 'MXU', rx: -18.4 },
  { name: 'VIP-ONT', rx: -9.5 },
  { name: 'CURB', rx: -11.2 },
];

const gponDown = 2.48832e9;
const gponUp = 1.24416e9;
const gemOverhead = 1.03;

// The home ONT's drop fiber gets bent for 90 seconds every 9 minutes: its
// receive power falls below the B+ sensitivity and the ONT loses signal.
const ponFaultPeriod = 9 * MINUTE;
const ponFaultWidth = 90 * SECOND;
const ponFaultUnit = 'ONT-H';

function register(reg) {
  const ponBps = reg.gaugeVec(
    'wm_pon_bps',
    'Simulated FTTx/PON link throughput in bits per second (tx = A->Z, downstream on access links).',
    ['link', 'direction']
  );
  const ponLinkStatus = reg.gaugeVec(
    'wm_pon_link_status',
    'Simulated FTTx/PON link operational status (1 = up, 0 = down).',
    ['link']
  );
  const ponRxDbm = reg.gaugeVec('wm_pon_rx_dbm', 'Simulated optical receive power at each ONU/ONT in dBm.', ['onu']);
  const ponOnuStatus = reg.gaugeVec('wm_pon_onu_status', 'Simulated ONU/ONT status (1 = up, 0 = loss of signal).', [
    'onu',
  ]);

  function setPon(link, tx, rx, capTx, capRx, up) {
    if (!up) {
      tx = 0;
      rx = 0;
    }
    ponBps.set([link, 'tx'], Math.min(tx, capTx));
    ponBps.set([link, 'rx'], Math.min(rx, capRx));
    ponLinkStatus.set([link], up ? 1 : 0);
  }

  return function simulatePON(p, step, nowMs) {
    const day = diurnal(gm, nowMs);
    const fault = inWindow(nowMs, ponFaultPeriod, ponFaultWidth);

    // Optical levels and unit status first: a unit without light passes no traffic.
    const unitUp = new Map();
    ponUnits.forEach((u, i) => {
      const onu = u.name;
      let rx = u.rx + 0.25 * p.noise2D(step / 50, i + 300);
      let up = true;
      if (onu === ponFaultUnit && fault) {
        rx = -31.5 + 0.3 * p.noise1D(step / 10);
        up = false;
      }
      ponRxDbm.set([onu], rx);
      ponOnuStatus.set([onu], up ? 1 : 0);
      unitUp.set(onu, up);
    });
    const isUp = (onu) => unitUp.get(onu) === true;

    // Subscriber links, summed per unit as they go.
    const unitDown = new Map();
    const unitUp2 = new Map();
    const get = (m, k) => m.get(k) ?? 0;
    let voiceDown = 0;
    let voiceUp = 0;
    ponLeaves.forEach((l, li) => {
      const up = isUp(l.onu);
      // Data bursts; voice trunks stay near their engineered load.
      const amp = l.voice ? 0.1 : 0.5;
      const noiseD = 1 + amp * p.noise2D(step / 80, li + 400);
      const noiseU = 1 + amp * p.noise2D(step / 80, li + 500);
      let d = l.down * noiseD;
      let u = l.up * noiseU;
      if (!l.voice) {
        // Data follows the day.
        d *= day;
        u *= day;
      }
      d = Math.min(d, l.cap);
      u = Math.min(u, l.cap);
      setPon(l.link, d, u, l.cap, l.cap, up);
      if (!up) {
        return;
      }
      unitDown.set(l.onu, get(unitDown, l.onu) + d);
      unitUp2.set(l.onu, get(unitUp2, l.onu) + u);
      if (l.voice) {
        voiceDown += d;
        voiceUp += u;
      }
    });

    // PON branches and the OLT's PON port (shared GPON capacity).
    let trunkDown = 0;
    let trunkUp = 0;
    for (const b of ponBranches) {
      const d = get(unitDown, b.onu) * gemOverhead;
      const u = get(unitUp2, b.onu) * gemOverhead;
      setPon(b.link, d, u, gponDown, gponUp, isUp(b.onu));
      trunkDown += d;
      trunkUp += u;
    }
    setPon('olt<->splitter', trunkDown, trunkUp, gponDown, gponUp, true);

    // Point-to-point GE units.
    setPon('olt<->vip-ont', get(unitDown, 'VIP-ONT'), get(unitUp2, 'VIP-ONT'), 1e9, 1e9, isUp('VIP-ONT'));
    setPon('olt<->curb', get(unitDown, 'CURB'), get(unitUp2, 'CURB'), 1e9, 1e9, isUp('CURB'));

    // Uplinks, A = OLT: tx is the subscribers' upstream, rx their downstream.
    const allDown = trunkDown / gemOverhead + get(unitDown, 'VIP-ONT') + get(unitDown, 'CURB');
    const allUp = trunkUp / gemOverhead + get(unitUp2, 'VIP-ONT') + get(unitUp2, 'CURB');
    const dataDown = allDown - voiceDown;
    const dataUp = allUp - voiceUp;
    setPon('olt<->sdh', voiceUp, voiceDown, 155.52e6, 155.52e6, true);
    setPon('olt<->psn', dataUp, dataDown, 1e9, 1e9, true);

    // Beyond the OLT: SDH hands voice to the PSTN and mobile core, the
    // packet network hands data to the Internet and the mobile core.
    setPon('sdh<->pstn', voiceUp * 0.4, voiceDown * 0.4, 155.52e6, 155.52e6, true);
    setPon('sdh<->plmn-1', voiceUp * 0.6, voiceDown * 0.6, 155.52e6, 155.52e6, true);
    setPon('psn<->internet', dataUp * 0.92, dataDown * 0.92, 10e9, 10e9, true);
    setPon('psn<->plmn-2', dataUp * 0.08, dataDown * 0.08, 1e9, 1e9, true);
  };
}

module.exports = { register };
