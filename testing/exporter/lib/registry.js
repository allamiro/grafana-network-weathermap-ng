'use strict';

// A minimal Prometheus registry with gauge vectors, writing the text
// exposition format (version 0.0.4) byte for byte as the Go client
// (client_golang with prometheus/common's expfmt) writes it: families sorted
// by name, label pairs sorted by label name, series sorted by label values,
// and values formatted like Go's strconv.FormatFloat(v, 'g', -1, 64).

// formatFloat is expfmt's writeFloat: 1, 0, -1, NaN and the infinities
// spelled out, everything else as Go's shortest 'g' format, which switches to
// an exponent (two digits at least) below 1e-4 and from 1e+06 on, where
// JavaScript's String() switches at 1e-7 and 1e21.
function formatFloat(v) {
  if (v === 1) {
    return '1';
  }
  if (v === 0) {
    return '0';
  }
  if (v === -1) {
    return '-1';
  }
  if (Number.isNaN(v)) {
    return 'NaN';
  }
  if (v === Infinity) {
    return '+Inf';
  }
  if (v === -Infinity) {
    return '-Inf';
  }
  const neg = v < 0;
  // toExponential() without digits gives the shortest digits that round-trip.
  const [mant, expStr] = Math.abs(v).toExponential().split('e');
  const digits = mant.replace('.', '');
  const exp = Number(expStr);
  const nd = digits.length;
  let out;
  if (exp < -4 || exp >= 6) {
    const e = Math.abs(exp);
    out =
      digits[0] + (nd > 1 ? '.' + digits.slice(1) : '') + 'e' + (exp < 0 ? '-' : '+') + (e < 10 ? '0' + e : String(e));
  } else {
    const dp = exp + 1;
    if (dp > 0) {
      out = digits.slice(0, dp).padEnd(dp, '0');
      if (nd > dp) {
        out += '.' + digits.slice(dp);
      }
    } else {
      out = '0.' + '0'.repeat(-dp) + digits;
    }
  }
  return neg ? '-' + out : out;
}

function escapeHelp(s) {
  return s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
}

function escapeLabelValue(s) {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

// Go compares strings byte-wise (UTF-8); JavaScript by UTF-16 code unit.
function compareBytes(a, b) {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

class Vec {
  constructor(name, help, labelNames, type = 'gauge') {
    this.name = name;
    this.help = help;
    this.type = type;
    this.labelNames = labelNames;
    // The label positions in label-name order, as the exposition sorts them.
    this.order = labelNames
      .map((n, i) => [n, i])
      .sort((a, b) => compareBytes(a[0], b[0]))
      .map(([, i]) => i);
    this.series = new Map();
  }

  key(values) {
    if (values.length !== this.labelNames.length) {
      throw new Error(`${this.name}: expected ${this.labelNames.length} label values, got ${values.length}`);
    }
    return values.join('\u0000');
  }

  set(values, v) {
    this.series.set(this.key(values), { values: [...values], v });
  }

  get(values) {
    const s = this.series.get(this.key(values));
    return s ? s.v : 0;
  }

  delete(values) {
    this.series.delete(this.key(values));
  }

  render() {
    if (this.series.size === 0) {
      return '';
    }
    const rows = [...this.series.values()].map((s) => ({ sorted: this.order.map((i) => s.values[i]), v: s.v }));
    rows.sort((a, b) => {
      for (let i = 0; i < a.sorted.length; i++) {
        const c = compareBytes(a.sorted[i], b.sorted[i]);
        if (c !== 0) {
          return c;
        }
      }
      return 0;
    });
    let out = `# HELP ${this.name} ${escapeHelp(this.help)}\n# TYPE ${this.name} ${this.type}\n`;
    for (const r of rows) {
      const labels = this.order.map((i, k) => `${this.labelNames[i]}="${escapeLabelValue(r.sorted[k])}"`).join(',');
      out += `${this.name}${labels ? `{${labels}}` : ''} ${formatFloat(r.v)}\n`;
    }
    return out;
  }
}

class Registry {
  constructor() {
    this.vecs = new Map();
  }

  gaugeVec(name, help, labelNames) {
    return this.register(new Vec(name, help, labelNames, 'gauge'));
  }

  counterVec(name, help, labelNames) {
    return this.register(new Vec(name, help, labelNames, 'counter'));
  }

  register(vec) {
    if (this.vecs.has(vec.name)) {
      throw new Error(`duplicate metric ${vec.name}`);
    }
    this.vecs.set(vec.name, vec);
    return vec;
  }

  render() {
    return [...this.vecs.keys()]
      .sort(compareBytes)
      .map((name) => this.vecs.get(name).render())
      .join('');
  }
}

module.exports = { Registry, formatFloat };
