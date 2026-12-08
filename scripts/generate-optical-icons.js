#!/usr/bin/env node
/*
 * Draws the optical icon set (src/icons/optical/*.svg, #467) in the style of
 * the bundled Cisco symbols: a flat blue body in a 2.5-D oblique projection
 * with thin white edges, and a bold white glyph on the front face.
 *
 * Every icon shares the colour, edge width, glyph stroke and arrowhead set
 * here, so change them here and regenerate rather than editing an SVG:
 *   node scripts/generate-optical-icons.js
 */
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'src', 'icons', 'optical');

const BODY = '#0e6f9c'; // Cisco body blue
const EDGE = 0.788; // white face edges, as in the Cisco set
const GLYPH = 2.364; // white glyph stroke, as in the Cisco set
const HEAD_LEN = 5.5;
const HEAD_HALF = 3.5;

const num = (v) => String(+v.toFixed(2));
const pts = (p) => p.map(([x, y]) => `${num(x)},${num(y)}`).join(' ');

// --- bodies -----------------------------------------------------------------

// A box whose front face starts at (x, y + d), w wide and h tall, with its
// top and right side receding d up and to the right (45 degrees).
const box = (x, y, w, h, d) => {
  const fy = y + d;
  return {
    faces: [
      [
        [x, fy],
        [x + d, fy - d],
        [x + w + d, fy - d],
        [x + w, fy],
      ],
      [
        [x + w, fy],
        [x + w + d, fy - d],
        [x + w + d, fy - d + h],
        [x + w, fy + h],
      ],
      [
        [x, fy],
        [x + w, fy],
        [x + w, fy + h],
        [x, fy + h],
      ],
    ],
    front: { x, y: fy, w, h },
  };
};

const bodySvg = (faces) =>
  `<g fill="${BODY}" stroke="#fff" stroke-width="${EDGE}" stroke-linejoin="miter">` +
  faces.map((f) => (typeof f === 'string' ? `<path d="${f}"/>` : `<polygon points="${pts(f)}"/>`)).join('') +
  '</g>';

// --- glyphs -----------------------------------------------------------------

const head = (x1, y1, x2, y2) => {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const bx = x2 - ux * HEAD_LEN;
  const by = y2 - uy * HEAD_LEN;
  return {
    // the shaft stops inside the head so no gap shows between them
    shaftEnd: [bx + ux * 0.5, by + uy * 0.5],
    svg: `<polygon points="${pts([
      [x2, y2],
      [bx - uy * HEAD_HALF, by + ux * HEAD_HALF],
      [bx + uy * HEAD_HALF, by - ux * HEAD_HALF],
    ])}"/>`,
  };
};

// glyph() collects { lines: [path d], heads: [polygon], solids: [svg] }.
const glyph = () => ({ lines: [], heads: [], solids: [] });

const arrow = (g, x1, y1, x2, y2) => {
  const h = head(x1, y1, x2, y2);
  g.lines.push(`M${num(x1)} ${num(y1)}L${num(h.shaftEnd[0])} ${num(h.shaftEnd[1])}`);
  g.heads.push(h.svg);
};

const doubleArrow = (g, x1, y1, x2, y2) => {
  const a = head(x2, y2, x1, y1);
  const b = head(x1, y1, x2, y2);
  g.lines.push(`M${num(a.shaftEnd[0])} ${num(a.shaftEnd[1])}L${num(b.shaftEnd[0])} ${num(b.shaftEnd[1])}`);
  g.heads.push(a.svg, b.svg);
};

// A wave of `halves` half-periods, each `h` long, amplitude `a`, from (x, y).
const wave = (x, y, h, a, halves) => {
  let d = `Q${num(x + h / 2)} ${num(y - 2 * a)} ${num(x + h)} ${num(y)}`;
  for (let i = 2; i <= halves; i++) {
    d += `T${num(x + i * h)} ${num(y)}`;
  }
  return d;
};

const glyphSvg = (g) =>
  (g.lines.length
    ? `<g fill="none" stroke="#fff" stroke-width="${GLYPH}" stroke-linejoin="miter" stroke-linecap="butt">` +
      g.lines.map((d) => `<path d="${d}"/>`).join('') +
      '</g>'
    : '') + (g.heads.length || g.solids.length ? `<g fill="#fff">${g.heads.join('')}${g.solids.join('')}</g>` : '');

// --- icons --------------------------------------------------------------------

// The common cube: front 40 x 28, depth 10; front face spans x 0-40, y 10-38.
const CUBE = () => box(0, 0, 40, 28, 10);
// Tall chassis / frame: front 26 x 38, depth 10; front x 0-26, y 10-48.
const TALL = () => box(0, 0, 26, 38, 10);

const icons = {
  roadm: {
    title: 'ROADM (reconfigurable optical add-drop multiplexer)',
    draw() {
      const b = CUBE();
      const g = glyph();
      arrow(g, 5, 24, 35, 24); // express path
      doubleArrow(g, 20, 14, 20, 34); // add and drop, any direction
      return { faces: b.faces, g };
    },
  },
  oadm: {
    title: 'OADM (fixed optical add-drop multiplexer)',
    draw() {
      const b = CUBE();
      const g = glyph();
      arrow(g, 5, 18, 35, 18); // express path
      arrow(g, 13, 18, 13, 34); // drop
      arrow(g, 27, 34, 27, 19.6); // add, meeting the express path
      return { faces: b.faces, g };
    },
  },
  amplifier: {
    title: 'Optical amplifier (EDFA)',
    draw() {
      const b = CUBE();
      const g = glyph();
      g.lines.push('M3 24H11'); // the span coming in
      g.solids.push(
        `<polygon points="${pts([
          [11, 15],
          [11, 33],
          [26, 24],
        ])}"/>`
      ); // gain stage
      arrow(g, 25.5, 24, 37, 24);
      return { faces: b.faces, g };
    },
  },
  'raman-amplifier': {
    title: 'Raman amplifier',
    draw() {
      const b = CUBE();
      const g = glyph();
      g.lines.push('M3 28H10');
      g.solids.push(
        `<polygon points="${pts([
          [10, 21],
          [10, 35],
          [22, 28],
        ])}"/>`
      );
      arrow(g, 21.5, 28, 37, 28);
      // the pump runs against the signal, back into the span
      arrow(g, 36, 15.5, 17, 15.5);
      return { faces: b.faces, g };
    },
  },
  'mux-demux': {
    title: 'Mux / demux (DWDM filter)',
    draw() {
      const b = CUBE();
      const g = glyph();
      for (const y of [16, 24, 32]) {
        g.lines.push(`M4 ${y}H15`); // one wavelength each
      }
      g.solids.push(
        `<polygon points="${pts([
          [14.5, 13],
          [24, 19],
          [24, 29],
          [14.5, 35],
        ])}"/>`
      ); // the filter
      g.lines.push('M23.5 24H36'); // the combined fiber
      return { faces: b.faces, g };
    },
  },
  'optical-switch': {
    title: 'Optical switch / cross-connect (OXC)',
    draw() {
      const b = CUBE();
      const g = glyph();
      arrow(g, 6, 14, 34, 34);
      arrow(g, 6, 34, 34, 14);
      return { faces: b.faces, g };
    },
  },
  transponder: {
    title: 'Transponder (client signal to DWDM wavelength)',
    draw() {
      const b = CUBE();
      const g = glyph();
      const h = head(29.5, 24, 36, 24);
      g.lines.push(`M4 24H13${wave(13, 24, 5.5, 5, 3)}L${num(h.shaftEnd[0])} 24`);
      g.heads.push(h.svg);
      return { faces: b.faces, g };
    },
  },
  muxponder: {
    title: 'Muxponder (several clients onto one wavelength)',
    draw() {
      const b = CUBE();
      const g = glyph();
      const h = head(29.5, 24, 36, 24);
      g.lines.push('M4 16H9L15 24M4 32H9L15 24');
      g.lines.push(`M4 24H15${wave(15, 24, 4.8, 5, 3)}L${num(h.shaftEnd[0])} 24`);
      g.heads.push(h.svg);
      return { faces: b.faces, g };
    },
  },
  olt: {
    title: 'OLT (PON head end)',
    draw() {
      const b = TALL();
      const g = glyph();
      for (const y of [18, 25, 32, 39]) {
        g.lines.push(`M5 ${y}H21`); // PON line cards
      }
      return { faces: b.faces, g };
    },
  },
  splitter: {
    title: 'Passive optical splitter (1:N)',
    draw() {
      const b = CUBE();
      const g = glyph();
      // one fiber coming in, split into three outputs, as PON trees are drawn
      arrow(g, 20, 14, 20, 34);
      const left = head(9, 20, 9, 34);
      const right = head(31, 20, 31, 34);
      g.lines.push(`M9 ${num(left.shaftEnd[1])}V20H31V${num(right.shaftEnd[1])}`);
      g.heads.push(left.svg, right.svg);
      return { faces: b.faces, g };
    },
  },
  onu: {
    title: 'ONU / ONT unit (SFU, SBU, CBU: PON customer end)',
    draw() {
      // a flat desktop unit: front 40 x 18, depth 10; front x 0-40, y 10-28
      const b = box(0, 0, 40, 18, 10);
      const g = glyph();
      g.lines.push(`M4 19${wave(4, 19, 4, 3.5, 3)}`); // the PON side
      for (const x of [21, 27, 33]) {
        g.solids.push(`<rect x="${x}" y="16.5" width="4" height="5"/>`); // user ports
      }
      return { faces: b.faces, g };
    },
  },
  mdu: {
    title: 'MDU / MxU (multi-dwelling, building or curb ONU)',
    draw() {
      const b = TALL();
      const g = glyph();
      g.lines.push(`M4 18${wave(4, 18, 4.5, 3, 4)}`); // the PON side
      for (const y of [25, 31, 37, 43]) {
        for (const x of [4.5, 11, 17.5]) {
          g.solids.push(`<rect x="${x}" y="${y - 2}" width="4" height="4"/>`); // subscriber ports
        }
      }
      return { faces: b.faces, g };
    },
  },
  ont: {
    title: 'ONT (home fiber terminal, FTTH)',
    draw() {
      // a house prism: walls x 0-30, y 23-43, roof apex (15, 10), depth 10
      const faces = [
        [
          [0, 23],
          [15, 10],
          [25, 0],
          [10, 13],
        ], // left roof slope
        [
          [15, 10],
          [25, 0],
          [40, 13],
          [30, 23],
        ], // right roof slope
        [
          [30, 23],
          [40, 13],
          [40, 33],
          [30, 43],
        ], // side wall
        [
          [0, 23],
          [15, 10],
          [30, 23],
          [30, 43],
          [0, 43],
        ], // front
      ];
      const g = glyph();
      g.lines.push(`M5 34${wave(5, 34, 5, 4, 4)}`); // light arriving over fiber
      return { faces, g };
    },
  },
  otdr: {
    title: 'OTDR (optical time-domain reflectometer)',
    draw() {
      const b = CUBE();
      const g = glyph();
      g.lines.push('M7 14V32H34'); // the instrument's trace axes
      // trace: fiber loss slope, a reflective event, then the fiber end
      g.lines.push('M11 15L16 19L18 15.5L20 21L27 24L29 28H34');
      return { faces: b.faces, g };
    },
  },
  odf: {
    title: 'Optical distribution frame (ODF)',
    draw() {
      const b = CUBE();
      const g = glyph();
      for (const y of [17, 24, 31]) {
        for (const x of [8, 16, 24, 32]) {
          g.solids.push(`<circle cx="${x}" cy="${y}" r="2.2"/>`); // fiber adapters
        }
      }
      return { faces: b.faces, g };
    },
  },
  'splice-closure': {
    title: 'Fiber splice closure',
    draw() {
      // dome closure: body x 0-30, dome apex y 0, base ellipse at y 42
      const faces = [
        'M0 15A15 15 0 0 1 30 15V42A15 5 0 0 1 0 42Z',
        'M0 15A15 5 0 0 0 30 15', // dome to body seam
        'M0 36A15 5 0 0 0 30 36', // clamp ring
      ];
      const g = glyph();
      g.lines.push('M4 27H26'); // the fiber
      g.solids.push('<rect x="10.5" y="24.5" width="9" height="5"/>'); // splice sleeve
      return { faces, g };
    },
  },
  transceiver: {
    title: 'Pluggable optical transceiver (SFP / QSFP)',
    draw() {
      // a module seen from its port end: front 18 x 12, depth 20; front x 0-18, y 20-32
      const b = box(0, 0, 18, 12, 20);
      const g = glyph();
      g.solids.push(
        '<rect x="3.5" y="23.5" width="4.5" height="5"/>',
        '<rect x="10" y="23.5" width="4.5" height="5"/>'
      ); // duplex LC
      return { faces: b.faces, g };
    },
  },
};

// Extent of the body geometry (the glyph always sits inside the body).
const extent = (faces) => {
  let maxX = 0;
  let maxY = 0;
  for (const f of faces) {
    const coords =
      typeof f === 'string'
        ? (f.match(/-?\d+(\.\d+)?/g) || []).map(Number).reduce((acc, v, i, all) => {
            // only absolute M/L/V/H/A endpoints matter here; the closure path is
            // bounded by its own numbers, which never exceed the drawn width/height
            if (i % 2 === 0 && i + 1 < all.length) {
              acc.push([v, all[i + 1]]);
            }
            return acc;
          }, [])
        : f;
    for (const [x, y] of coords) {
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return { w: maxX, h: maxY };
};

const render = (name, icon) => {
  const { faces, g } = icon.draw();
  const ex = icon.size || extent(faces);
  const w = num(ex.w + 1);
  const h = num(ex.h + 1);
  return (
    // the -0.5 origin keeps the half-width white edge on the canvas
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.5 -0.5 ${w} ${h}">` +
    `<title>${icon.title}</title>` +
    bodySvg(faces) +
    glyphSvg(g) +
    '</svg>\n'
  );
};

// The closure's outline bulges past its path numbers (arcs), so give its size.
icons['splice-closure'].size = { w: 30, h: 47 };

if (require.main === module) {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, icon] of Object.entries(icons)) {
    fs.writeFileSync(path.join(OUT, `${name}.svg`), render(name, icon));
  }
  console.log(`wrote ${Object.keys(icons).length} icons to ${path.relative(process.cwd(), OUT)}`);
}

module.exports = { icons, render };
