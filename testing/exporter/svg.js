'use strict';

// The background pictures the demo dashboards load from the exporter.

const fs = require('node:fs');
const path = require('node:path');

// worldmapSVG is "BlankMap-World-Equirectangular.svg" from Wikimedia Commons
// (public domain), recolored for dark dashboards and wrapped in a 900x620
// canvas so node positions in the global-backbone demo map 1:1 to pixels.
const worldmapSVG = fs.readFileSync(path.join(__dirname, 'assets', 'worldmap.svg'));

// Reusable, vendor-neutral SVG faceplate components for rack drawings —
// modeled on common rear-panel layouts (RJ45 groups with yellow tabs, SFP
// cages, hot-swap PSU modules with fans, vent grilles, VGA/serial connectors,
// C13 PDU outlets). Compose these to draw device faceplates; weathermap
// status nodes are placed inside fpPortFrame frames so the live status square
// appears seated in a metal port opening.
//
// All coordinates are centers unless noted. Colors follow the dark demo theme.

// fpPortFrame draws a recessed metal opening sized to sit behind a small
// weathermap status node (~24x18): the node renders inside the frame.
function fpPortFrame(cx, cy) {
  return `<rect x="${cx - 15}" y="${cy - 12}" width="30" height="24" rx="3" fill="#0e1014" stroke="#4a5162" stroke-width="1.5"/>`;
}

// fpGroupTab draws the port-group marker strip common on switch faceplates,
// spanning x1..x2 at height y. Drawn in a neutral tone: on a weathermap,
// yellow is a load color, so a yellow strip reads as a cable.
function fpGroupTab(x1, x2, y) {
  return `<rect x="${x1}" y="${y}" width="${x2 - x1}" height="2" rx="1" fill="#4a5162"/>`;
}

// fpRJ45 draws a small realistic RJ45 jack (pin strip + clip notch) for
// decorative rows like patch panels where no status node overlays it.
function fpRJ45(cx, cy) {
  const x = cx - 8;
  const y = cy - 8;
  return (
    `<g><rect x="${x}" y="${y}" width="16" height="16" rx="2" fill="#0e1014" stroke="#39445a" stroke-width="1"/>` +
    `<rect x="${x + 3}" y="${y + 2}" width="10" height="3" fill="#2e3a4d"/>` +
    `<rect x="${x + 5}" y="${y + 12}" width="6" height="3" fill="#1b2330"/></g>`
  );
}

// fpSFP draws an SFP/SFP+ cage with its pull tab.
function fpSFP(cx, cy) {
  const x = cx - 17;
  const y = cy - 7;
  return (
    `<g><rect x="${x}" y="${y}" width="34" height="14" rx="2" fill="#0e1014" stroke="#4a5162" stroke-width="1.2"/>` +
    `<rect x="${x + 3}" y="${y + 4}" width="20" height="6" fill="#1b2330"/>` +
    `<rect x="${x + 26}" y="${y + 3}" width="5" height="8" rx="1" fill="#3d4556"/></g>`
  );
}

// fpFan draws a fan opening with blades, as on PSU modules and chassis vents.
function fpFan(cx, cy, r) {
  let s = `<g><circle cx="${cx}" cy="${cy}" r="${r}" fill="#0e1014" stroke="#39445a" stroke-width="1.2"/>`;
  // four blades as arcs approximated with rotated ellipses
  for (let a = 0; a < 4; a++) {
    s += `<ellipse cx="${cx}" cy="${cy}" rx="${r - 3}" ry="3" fill="#232a38" transform="rotate(${a * 45} ${cx} ${cy})"/>`;
  }
  return s + `<circle cx="${cx}" cy="${cy}" r="3" fill="#3d4556"/></g>`;
}

// fpVent draws a dot-grid ventilation grille w x h at top-left x,y.
function fpVent(x, y, w, h) {
  let s = '<g fill="#0e1014">';
  for (let yy = y; yy < y + h; yy += 6) {
    const off = Math.trunc((yy - y) / 6) % 2 === 1 ? 3 : 0;
    for (let xx = x + off; xx < x + w; xx += 6) {
      s += `<circle cx="${xx}" cy="${yy}" r="1.6"/>`;
    }
  }
  return s + '</g>';
}

// fpC13 draws a C13 PDU outlet: the socket's outline with its two chamfered
// top corners. A status node sits inside it to show whether the outlet is
// energized.
function fpC13(cx, cy) {
  return (
    `<path d="M${cx - 14},${cy + 12} V${cy - 5} L${cx - 7},${cy - 12}` +
    ` H${cx + 7} L${cx + 14},${cy - 5} V${cy + 12} Z" fill="#0e1014" stroke="#5a6478" stroke-width="1.5"/>`
  );
}

// fpCableManager draws a 1U horizontal cable manager h px tall: a brush slot
// with D-rings, top-left x,y, w wide. Cables are routed through it.
function fpCableManager(x, y, w, h) {
  let s =
    `<g><rect x="${x}" y="${y + 1}" width="${w}" height="${h - 2}" rx="3" fill="#15181e" stroke="#2a303b" stroke-width="1.5"/>` +
    `<rect x="${x + 8}" y="${y + Math.trunc(h / 2) - 2}" width="${w - 16}" height="5" rx="2.5" fill="#0b0d11"/>`;
  for (let i = 0; i < 5; i++) {
    const rx = x + 40 + Math.trunc((i * (w - 80)) / 4) - 11;
    s += `<rect x="${rx}" y="${y + 4}" width="22" height="${h - 8}" rx="7" fill="none" stroke="#2f3644" stroke-width="2"/>`;
  }
  return s + '</g>';
}

// fpDriveBay draws a hot-swap drive carrier, top-left x,y: handle, latch and
// activity light (unlit: the map shows real status, not decoration).
function fpDriveBay(x, y) {
  return (
    `<g><rect x="${x}" y="${y}" width="46" height="24" rx="2" fill="#2a303c" stroke="#3a4558" stroke-width="1.2"/>` +
    `<rect x="${x + 4}" y="${y + 4}" width="28" height="16" rx="1.5" fill="none" stroke="#3a4558" stroke-width="1"/>` +
    `<rect x="${x + 36}" y="${y + 5}" width="5" height="14" rx="1.5" fill="#3d4556"/>` +
    `<circle cx="${x + 38}" cy="${y + 3}" r="1.3" fill="#4a5162"/></g>`
  );
}

function rackHoles() {
  let out = '';
  for (let y = 60; y <= 560; y += 25) {
    out += `<circle cx="135" cy="${y}" r="4"/><circle cx="765" cy="${y}" r="4"/>`;
  }
  return out;
}

// rackSVG is a rack/switch faceplate diagram used as the background by the
// rack port-status demo dashboard: a 1U 24-port switch drawn inside a rack
// outline. The port squares themselves are weathermap nodes colored by status.
function rackSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 620">
  <rect width="900" height="620" fill="#14161c"/>
  <!-- rack frame -->
  <rect x="120" y="40" width="660" height="540" rx="10" fill="#1b1e26" stroke="#4a5162" stroke-width="4"/>
  <line x1="150" y1="40" x2="150" y2="580" stroke="#2e3340" stroke-width="2"/>
  <line x1="750" y1="40" x2="750" y2="580" stroke="#2e3340" stroke-width="2"/>
  <!-- rail holes -->
  <g fill="#2e3340">${rackHoles()}</g>
  <!-- 1U switch: RACK1-TOR -->
  <rect x="160" y="150" width="580" height="150" rx="6" fill="#232a38" stroke="#39445a" stroke-width="3"/>
  <text x="175" y="180" fill="#6b7280" font-family="sans-serif" font-size="20">RACK1-TOR — 24x 1GbE + 2x 10GbE uplinks</text>
  <!-- patch panel + blank units -->
  <rect x="160" y="330" width="580" height="60" rx="6" fill="#1f2430" stroke="#2e3340" stroke-width="2"/>
  <text x="175" y="367" fill="#4a5162" font-family="sans-serif" font-size="16">patch panel</text>
  <rect x="160" y="420" width="580" height="60" rx="6" fill="#1f2430" stroke="#2e3340" stroke-width="2"/>
  <rect x="160" y="60" width="580" height="60" rx="6" fill="#1f2430" stroke="#2e3340" stroke-width="2"/>
  <text x="175" y="97" fill="#4a5162" font-family="sans-serif" font-size="16">cable management</text>
</svg>`;
}

// rack2SVG is RACK B-02 for the rack-cabling demos: the rear elevation of a
// 28U rack at 32 px per U, cabling side, laid out like a company rack
// elevation: patch panel and network gear at the top, each with a cable
// manager, then out-of-band console, servers, KVM drawer, SAN and NAS storage,
// and a UPS at the bottom, with blank panels between the groups. Two vertical
// PDUs carry 12 C13 outlets each. The port/NIC/PSU/outlet squares are
// weathermap nodes and the cables are links routed through the left (network)
// and right (power) cable channels. Every port, NIC, PSU inlet and outlet sits
// where buildRackCabling (testing/scripts/generate-scenario-dashboards.js)
// places its status node, so change both together.
function rack2SVG() {
  const top = 66;
  const pitch = 32;
  const units = 28;
  const fx = 260; // faceplate left edge
  const fw = 500; // and width
  const row = (i) => top + i * pitch;
  const label = (y, name, kind) =>
    `<text x="270" y="${y + 13}" fill="#d5dae3" font-family="sans-serif" font-size="11" font-weight="600">${name}</text>` +
    `<text x="270" y="${y + 25}" fill="#7d8698" font-family="sans-serif" font-size="8.5">${kind}</text>`;
  const plate = (y, u, fill) =>
    `<rect x="${fx}" y="${y + 1}" width="${fw}" height="${u * pitch - 2}" rx="3" fill="${fill}" stroke="#3a4558" stroke-width="1.5"/>`;
  const box = (x, y, bw, bh) =>
    `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="3" fill="#1b2027" stroke="#4a5162" stroke-width="1.2"/>`;
  const blank = (i) => {
    const y = row(i);
    return (
      `<rect x="${fx}" y="${y + 1}" width="${fw}" height="${pitch - 2}" rx="3" fill="#191c23" stroke="#2a303b" stroke-width="1"/>` +
      `<circle cx="${fx + 10}" cy="${y + 16}" r="2.5" fill="#2e3340"/><circle cx="${fx + fw - 10}" cy="${y + 16}" r="2.5" fill="#2e3340"/>`
    );
  };

  // Rails: three holes per U, U numbers counted from the bottom.
  let rails = '<g fill="#2e3340">';
  let numbers = '<g fill="#5a6478" font-family="sans-serif" font-size="9" text-anchor="end">';
  for (let i = 0; i < units; i++) {
    const y = row(i);
    for (const dy of [6, 16, 26]) {
      rails += `<circle cx="140" cy="${y + dy}" r="2.5"/><circle cx="780" cy="${y + dy}" r="2.5"/>`;
    }
    numbers += `<text x="112" y="${y + 19}">${units - i}</text>`;
  }
  rails += '</g>';
  numbers += '</g>';

  let dev = '';
  // U28: fiber patch panel, where the carrier's WAN handoff lands.
  dev += plate(row(0), 1, '#1d2533') + label(row(0), 'PP-01', 'fiber patch panel · 12 LC');
  for (let c = 0; c < 12; c++) {
    const x = 420 + 26 * c;
    dev +=
      `<rect x="${x}" y="${row(0) + 10}" width="8" height="12" rx="1.5" fill="#0e1014" stroke="#4a5162"/>` +
      `<rect x="${x + 10}" y="${row(0) + 10}" width="8" height="12" rx="1.5" fill="#0e1014" stroke="#4a5162"/>`;
  }
  // U27, U25, U23, U21, U19: cable managers under each network device.
  for (const i of [1, 3, 5, 7, 9]) {
    dev += fpCableManager(fx, row(i), fw, pitch);
  }
  // U26 router, U24 firewall: four ports each.
  dev +=
    plate(row(2), 1, '#1d2533') +
    label(row(2), 'R-RTR', '1U edge router') +
    fpSFP(690, row(2) + 16) +
    fpSFP(732, row(2) + 16);
  dev += plate(row(4), 1, '#1d2533') + label(row(4), 'R-FW', '1U firewall') + fpFan(725, row(4) + 16, 11);
  for (let p = 0; p < 4; p++) {
    dev += fpPortFrame(450 + 50 * p, row(2) + 16) + fpPortFrame(450 + 50 * p, row(4) + 16);
  }
  // U22, U20: 8-port access switches.
  dev += plate(row(6), 1, '#1d2533') + label(row(6), 'R-SW1', '1U access switch');
  dev += plate(row(8), 1, '#1d2533') + label(row(8), 'R-SW2', '1U access switch');
  for (let p = 0; p < 8; p++) {
    dev += fpPortFrame(420 + 42 * p, row(6) + 16) + fpPortFrame(420 + 42 * p, row(8) + 16);
  }
  dev +=
    fpGroupTab(405, 561, row(6) + 30) +
    fpGroupTab(573, 729, row(6) + 30) +
    fpGroupTab(405, 561, row(8) + 30) +
    fpGroupTab(573, 729, row(8) + 30);
  // U18: out-of-band console server: serial lines to every device's console.
  dev += plate(row(10), 1, '#1d2533') + label(row(10), 'OOB-1', '1U console server');
  for (let c = 0; c < 8; c++) {
    dev += fpRJ45(430 + 30 * c, row(10) + 16);
  }
  dev +=
    fpRJ45(700, row(10) + 16) +
    `<text x="714" y="${row(10) + 20}" fill="#5a6478" font-family="sans-serif" font-size="8">mgmt</text>`;
  dev += blank(11);

  // Servers: SRV-1 (2U, U16-15), SRV-2 (1U, U14), SRV-3 (2U, U13-12). NICs
  // and iLO on the I/O row, A/B PSU inlets on the right; SRV-2 has one PSU.
  // io is the I/O row's offset from the server's top edge.
  const server = (i, u, io, name, dual) => {
    const y = row(i);
    const cy = y + io;
    let out = plate(y, u, '#232a38') + label(y, name, u + 'U server');
    if (u === 2) {
      out += fpVent(350, y + 6, 130, 22);
    } else {
      out += fpVent(350, y + 8, 130, 16);
    }
    out += fpPortFrame(530, cy) + fpPortFrame(585, cy) + fpPortFrame(640, cy);
    if (dual) {
      out += box(678, y + 4, 80, u * pitch - 8) + fpPortFrame(700, cy) + fpPortFrame(740, cy);
    } else {
      out += box(718, y + 4, 40, u * pitch - 8) + fpPortFrame(740, cy);
    }
    return out;
  };
  // SRV-1's I/O row sits high to leave room under it for its second NIC's run.
  dev += server(12, 2, 32, 'SRV-1', true) + server(14, 1, 16, 'SRV-2', false) + server(15, 2, 40, 'SRV-3', true);

  // U11: KVM console drawer (folded).
  const kvm = row(17);
  dev +=
    plate(kvm, 1, '#20242c') +
    label(kvm, 'KVM-1', '1U console drawer') +
    `<rect x="420" y="${kvm + 12}" width="250" height="8" rx="4" fill="#2a303c" stroke="#3a4558"/>` +
    `<rect x="700" y="${kvm + 9}" width="40" height="14" rx="3" fill="none" stroke="#4a5162" stroke-width="1.5"/>`;
  dev += blank(18);

  // U9-8: SAN-1, a 2U block-storage array: small-form-factor drives, two
  // controllers (one FC port each, stacked) and dual PSUs.
  const san = row(19);
  dev += plate(san, 2, '#20242c') + label(san, 'SAN-1', '2U storage array · FC');
  for (let c = 0; c < 12; c++) {
    dev +=
      `<rect x="${360 + 17 * c}" y="${san + 8}" width="13" height="48" rx="1.5" fill="#2a303c" stroke="#3a4558"/>` +
      `<circle cx="${366 + 17 * c}" cy="${san + 13}" r="1.3" fill="#4a5162"/>`;
  }
  dev +=
    box(574, san + 4, 52, 26) +
    box(574, san + 34, 52, 26) +
    fpPortFrame(600, san + 16) +
    fpPortFrame(600, san + 48) +
    box(678, san + 4, 80, 56) +
    fpFan(700, san + 16, 7) +
    fpFan(740, san + 16, 7) +
    fpPortFrame(700, san + 48) +
    fpPortFrame(740, san + 48);

  // U7-4: NAS-1, 4U file storage: twelve 3.5" bays, two 10G ports, dual PSUs.
  const nas = row(21);
  dev += plate(nas, 4, '#20242c') + label(nas, 'NAS-1', '4U file storage · 12 bays');
  for (let rr = 0; rr < 2; rr++) {
    for (let c = 0; c < 6; c++) {
      dev += fpDriveBay(380 + 48 * c, nas + 12 + 30 * rr);
    }
  }
  dev +=
    fpVent(270, nas + 70, 180, 24) +
    fpPortFrame(500, nas + 108) +
    fpPortFrame(550, nas + 108) +
    box(678, nas + 52, 80, 72) +
    fpFan(700, nas + 68, 7) +
    fpFan(740, nas + 68, 7) +
    fpPortFrame(700, nas + 108) +
    fpPortFrame(740, nas + 108);
  dev += blank(25);

  // U2-1: UPS-1 feeding PDU-A. Drawn only: its load and battery are not
  // simulated.
  const ups = row(26);
  dev +=
    plate(ups, 2, '#1e2229') +
    label(ups, 'UPS-1', '2U UPS · 3 kVA') +
    `<rect x="400" y="${ups + 12}" width="110" height="40" rx="3" fill="#0d1210" stroke="#2e3340" stroke-width="1.2"/>` +
    '<g fill="#2f4a3a">';
  for (let b = 0; b < 5; b++) {
    dev += `<rect x="${410 + 18 * b}" y="${ups + 24}" width="12" height="16" rx="1.5"/>`;
  }
  dev += '</g>' + fpVent(530, ups + 10, 70, 44);
  for (let o = 0; o < 4; o++) {
    dev += fpC13(630 + 36 * o, ups + 34);
  }

  // Vertical PDUs: header with name, load display and breaker, then twelve
  // C13 outlets 60 px apart.
  const pdu = (x, name, feed) => {
    const cx = x + 28;
    let out =
      `<rect x="${x}" y="70" width="56" height="888" rx="6" fill="#1f2430" stroke="#39445a" stroke-width="2.5"/>` +
      `<text x="${cx}" y="90" text-anchor="middle" fill="#d5dae3" font-family="sans-serif" font-size="11" font-weight="600">${name}</text>` +
      `<rect x="${x + 8}" y="100" width="40" height="18" rx="2" fill="#0d1210" stroke="#2e3340"/>` +
      `<text x="${cx}" y="113" text-anchor="middle" fill="#6fae7c" font-family="monospace" font-size="9">16 A</text>` +
      `<rect x="${x + 14}" y="128" width="28" height="14" rx="2" fill="#262c38" stroke="#3a4558"/>` +
      `<rect x="${x + 18}" y="131" width="8" height="8" rx="1" fill="#5a6478"/>`;
    for (let o = 1; o <= 12; o++) {
      out += fpC13(cx, 190 + 60 * (o - 1));
    }
    // Input cord out of the bottom of the strip; the feed is named above it.
    return (
      out +
      `<path d="M${cx},958 V974" stroke="#3a4558" stroke-width="5" stroke-linecap="round"/>` +
      `<text x="${cx}" y="60" text-anchor="middle" fill="#8a93a5" font-family="sans-serif" font-size="10">${feed}</text>`
    );
  };

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 1010">
  <rect width="1100" height="1010" fill="#14161c"/>
  <text x="120" y="32" fill="#c7cdd9" font-family="sans-serif" font-size="17" font-weight="600">RACK B-02 — 28U, cabling side</text>
  <rect x="120" y="50" width="680" height="922" rx="8" fill="#1b1e26" stroke="#4a5162" stroke-width="4"/>
  ${rails}${numbers}
  <!-- left cable channel -->
  <rect x="152" y="58" width="100" height="906" rx="4" fill="#181c24" stroke="#252b36" stroke-width="1"/>
  <text x="160" y="72" fill="#4a5568" font-family="sans-serif" font-size="9">CABLES</text>
  ${dev}
  ${pdu(870, 'PDU-A', 'A feed · UPS')}${pdu(970, 'PDU-B', 'B feed · utility')}
  <g font-family="sans-serif" font-size="11">
    <rect x="120" y="980" width="440" height="26" rx="4" fill="#181c24" stroke="#2e3340"/>
    <rect x="132" y="988" width="10" height="10" rx="2" fill="#73BF69"/><text x="147" y="997" fill="#8a93a5">up</text>
    <rect x="173" y="988" width="10" height="10" rx="2" fill="#F2495C"/><text x="188" y="997" fill="#8a93a5">down / off</text>
    <rect x="255" y="988" width="10" height="10" rx="2" fill="#55575c"/><text x="270" y="997" fill="#8a93a5">disabled</text>
    <text x="332" y="997" fill="#8a93a5">thick = data · thin = power (W)</text>
  </g>
</svg>`;
}

function gridLines() {
  let out = '';
  for (let x = 0; x <= 900; x += 60) {
    out += `<line x1="${x}" y1="0" x2="${x}" y2="620"/>`;
  }
  for (let y = 0; y <= 620; y += 60) {
    out += `<line x1="0" y1="${y}" x2="900" y2="${y}"/>`;
  }
  return out;
}

// floorplanSVG is a simple server-room floor plan used as the map background
// by the floor-plan demo dashboard (port 8080 is published by the
// docker-compose so the browser can load it).
function floorplanSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 620">
  <rect width="900" height="620" fill="#14161c"/>
  <g stroke="#2e3340" stroke-width="1">${gridLines()}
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
</svg>`;
}

// ponSVG is the PON demo's access-scenario boxes as a background picture:
// dashed boxes that group each scenario, as in the reference diagram. The
// demo now draws them as zones (#530); this stays as the worked example of
// the picture approach (Move With Map on a background SVG).
function ponSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1250 870">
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
</svg>`;
}

// The pictures never change, so each is built once.
const pictures = {
  '/floorplan.svg': Buffer.from(floorplanSVG()),
  '/pon.svg': Buffer.from(ponSVG()),
  '/worldmap.svg': worldmapSVG,
  '/rack.svg': Buffer.from(rackSVG()),
  '/rack2.svg': Buffer.from(rack2SVG()),
};

module.exports = { pictures };
