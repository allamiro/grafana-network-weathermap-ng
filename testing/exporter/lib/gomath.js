'use strict';

// Ports of the Go math functions the exporter's simulations use, operation for
// operation, so the Node exporter reports the same float64 values the Go one
// did on linux/amd64 (the platform of the Docker images and CI). V8's
// Math.sin, Math.pow and Math.exp are accurate too, but differ from Go's in the
// last bit for some inputs, and every digit shows up in the exposition.
//
// Sources: Go's src/math (sin.go, pow.go, log.go, log10.go, erf.go, floor.go)
// and exp_amd64.s, the assembly Exp that Go uses on amd64. With AVX and FMA,
// which every x86-64 CPU that runs CI has, that Exp evaluates its polynomial
// with fused multiply-adds; fma() below rounds a*b+c once, like the CPU.

const f64 = new Float64Array(1);
const u64 = new BigUint64Array(f64.buffer);

function bits(x) {
  f64[0] = x;
  return u64[0];
}

function fromBits(b) {
  u64[0] = BigInt.asUintN(64, b);
  return f64[0];
}

// pow2 is 2**k, exact, for k in the normal range.
function pow2(k) {
  return fromBits(BigInt(k + 1023) << 52n);
}

// scale2 is x * 2**k without intermediate overflow or underflow.
function scale2(x, k) {
  while (k > 1000) {
    x *= pow2(1000);
    k -= 1000;
  }
  while (k < -1000) {
    x *= pow2(-1000);
    k += 1000;
  }
  return x * pow2(k);
}

// decompose returns [m, e] with x = m * 2**e exactly, m a signed BigInt.
function decompose(x) {
  const b = bits(x);
  const sign = b >> 63n ? -1n : 1n;
  const exp = Number((b >> 52n) & 0x7ffn);
  let mant = b & 0xfffffffffffffn;
  let e;
  if (exp === 0) {
    e = -1074;
  } else {
    mant |= 1n << 52n;
    e = exp - 1075;
  }
  return [sign * mant, e];
}

// fma returns a*b+c rounded once (round to nearest, ties to even), like the
// VFMADD instructions. Finite, normal results only, which is all Exp needs.
function fma(a, b, c) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) {
    return a * b + c;
  }
  const [ma, ea] = decompose(a);
  const [mb, eb] = decompose(b);
  const [mc, ec] = decompose(c);
  let mp = ma * mb;
  let ep = ea + eb;
  let e = Math.min(ep, ec);
  const s = (mp << BigInt(ep - e)) + (mc << BigInt(ec - e));
  if (s === 0n) {
    return a * b + c;
  }
  const neg = s < 0n;
  let abs = neg ? -s : s;
  const n = abs.toString(2).length;
  if (n > 53) {
    const shift = BigInt(n - 53);
    let q = abs >> shift;
    const rem = abs - (q << shift);
    const half = 1n << (shift - 1n);
    if (rem > half || (rem === half && (q & 1n) === 1n)) {
      q += 1n;
    }
    abs = q;
    e += n - 53;
  }
  const r = scale2(Number(abs), e);
  return neg ? -r : r;
}

// Go's math.Sin (sin.go). Arguments of 2**29 and above need Payne-Hanek
// reduction (trig_reduce.go); the exporter's are far below it.
const PI4A = 7.85398125648498535156e-1;
const PI4B = 3.77489470793079817668e-8;
const PI4C = 2.69515142907905952645e-15;
const FOUR_OVER_PI = 4 / Math.PI; // bit-identical to Go's 4/Pi constant: 0x3ff45f306dc9c883
const SIN = [
  1.5896230157654656806e-10, -2.50507477628578072866e-8, 2.75573136213857245213e-6, -1.98412698295895385996e-4,
  8.33333333332211858878e-3, -1.66666666666666307295e-1,
];
const COS = [
  -1.135853652138768173e-11, 2.08757008419747316778e-9, -2.75573141792967388112e-7, 2.48015872888517045348e-5,
  -1.38888888888730564116e-3, 4.16666666666665929218e-2,
];

function sin(x) {
  if (x === 0 || Number.isNaN(x)) {
    return x;
  }
  if (!Number.isFinite(x)) {
    return NaN;
  }
  let sign = false;
  if (x < 0) {
    x = -x;
    sign = true;
  }
  if (x >= 2 ** 29) {
    throw new RangeError('sin: argument needs Payne-Hanek reduction');
  }
  let j = Math.trunc(x * FOUR_OVER_PI);
  let y = j;
  if (j % 2 === 1) {
    j++;
    y++;
  }
  j %= 8;
  const z = x - y * PI4A - y * PI4B - y * PI4C;
  if (j > 3) {
    sign = !sign;
    j -= 4;
  }
  const zz = z * z;
  if (j === 1 || j === 2) {
    y =
      1.0 - 0.5 * zz + zz * zz * (((((COS[0] * zz + COS[1]) * zz + COS[2]) * zz + COS[3]) * zz + COS[4]) * zz + COS[5]);
  } else {
    y = z + z * zz * (((((SIN[0] * zz + SIN[1]) * zz + SIN[2]) * zz + SIN[3]) * zz + SIN[4]) * zz + SIN[5]);
  }
  return sign ? -y : y;
}

// Go's math.Frexp for finite, nonzero, normal x: x = frac * 2**exp, frac in [0.5, 1).
function frexp(x) {
  if (x === 0 || !Number.isFinite(x)) {
    return [x, 0];
  }
  let e = 0;
  if (Math.abs(x) < 2.2250738585072014e-308) {
    x *= 2 ** 52;
    e = -52;
  }
  const b = bits(x);
  e += Number((b >> 52n) & 0x7ffn) - 1022;
  const frac = fromBits((b & ~(0x7ffn << 52n)) | (1022n << 52n));
  return [frac, e];
}

// Go's math.Ldexp for results in the normal range.
function ldexp(frac, exp) {
  if (frac === 0 || !Number.isFinite(frac)) {
    return frac;
  }
  return scale2(frac, exp);
}

// Go's math.Log (log.go; the amd64 assembly computes the same operations).
const LN2_HI = 6.9314718036912381649e-1;
const LN2_LO = 1.90821492927058770002e-10;
const L1 = 6.66666666666673513e-1;
const L2 = 3.999999999940941908e-1;
const L3 = 2.857142874366239149e-1;
const L4 = 2.222219843214978396e-1;
const L5 = 1.818357216161805012e-1;
const L6 = 1.531383769920937332e-1;
const L7 = 1.479819860511658591e-1;

function log(x) {
  if (Number.isNaN(x) || x === Infinity) {
    return x;
  }
  if (x < 0) {
    return NaN;
  }
  if (x === 0) {
    return -Infinity;
  }
  let [f1, ki] = frexp(x);
  if (f1 < Math.SQRT1_2) {
    f1 *= 2;
    ki--;
  }
  const f = f1 - 1;
  const k = ki;
  const s = f / (2 + f);
  const s2 = s * s;
  const s4 = s2 * s2;
  const t1 = s2 * (L1 + s4 * (L3 + s4 * (L5 + s4 * L7)));
  const t2 = s4 * (L2 + s4 * (L4 + s4 * L6));
  const R = t1 + t2;
  const hfsq = 0.5 * f * f;
  return k * LN2_HI - (hfsq - (s * (hfsq + R) + k * LN2_LO) - f);
}

// Go's math.Log10 and math.Log2 (log10.go). Go's 1/Ln10 and 1/Ln2 constants
// round to the same float64s as Math.LOG10E and Math.LOG2E.
function log10(x) {
  return log(x) * Math.LOG10E;
}

function log2(x) {
  const [frac, exp] = frexp(x);
  if (frac === 0.5) {
    return exp - 1;
  }
  return log(frac) * Math.LOG2E + exp;
}

// Go's math.Exp on amd64 with FMA (exp_amd64.s, the avxfma path).
const LOG2E = 1.442695040888963407359924681001892;
const LN2U = 0.69314718055966295651160180568695068359375;
const LN2L = 0.28235290563031577122588448175013436025525412068e-12;
const EXP_OVERFLOW = 7.09782712893384e2;
const T = [
  0.5, 1.0, 2.0, 1.6666666666666666667e-1, 4.1666666666666666667e-2, 8.3333333333333333333e-3, 1.3888888888888888889e-3,
  1.984126984126984127e-4, 2.4801587301587301587e-5,
];

// CVTSD2SL: float64 to int32, rounding to nearest even.
function roundEven(x) {
  const r = Math.round(x);
  return r - x === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

function exp(x) {
  if (Number.isNaN(x) || x === Infinity) {
    return x;
  }
  if (x === -Infinity) {
    return 0;
  }
  if (x > EXP_OVERFLOW) {
    return Infinity;
  }
  let bx = roundEven(LOG2E * x);
  if (bx > 2147483647 || bx < -2147483648) {
    bx = -2147483648;
  }
  const k = bx;
  let x0 = fma(-LN2U, k, x);
  x0 = fma(-LN2L, k, x0);
  x0 *= 0.0625;
  let x1 = T[8];
  x1 = fma(x1, x0, T[7]);
  x1 = fma(x1, x0, T[6]);
  x1 = fma(x1, x0, T[5]);
  x1 = fma(x1, x0, T[4]);
  x1 = fma(x1, x0, T[3]);
  x1 = fma(x1, x0, T[0]);
  x1 = fma(x1, x0, T[1]);
  x0 *= x1;
  for (let i = 0; i < 3; i++) {
    x1 = x0 + T[2];
    x0 *= x1;
  }
  x1 = x0 + T[2];
  x0 = fma(x0, x1, T[1]);
  // return fr * 2**exponent
  bx += 0x3ff;
  if (bx <= 0) {
    if (bx < -52) {
      return 0;
    }
    bx += 0x3fe;
    x0 *= fromBits(BigInt(bx) << 52n);
    return x0 * fromBits(1n << 52n);
  }
  if (bx >= 0x7ff) {
    return Infinity;
  }
  return x0 * fromBits(BigInt(bx) << 52n);
}

// Go's math.Pow (pow.go).
function isOddInt(x) {
  if (Math.abs(x) >= 2 ** 53) {
    return false;
  }
  return Number.isInteger(x) && Math.abs(x % 2) === 1;
}

function pow(x, y) {
  if (y === 0 || x === 1) {
    return 1;
  }
  if (y === 1) {
    return x;
  }
  if (Number.isNaN(x) || Number.isNaN(y)) {
    return NaN;
  }
  if (x === 0) {
    const negZero = Object.is(x, -0);
    if (y < 0) {
      return negZero && isOddInt(y) ? -Infinity : Infinity;
    }
    return negZero && isOddInt(y) ? x : 0;
  }
  if (!Number.isFinite(y)) {
    if (x === -1) {
      return 1;
    }
    return Math.abs(x) < 1 === (y === Infinity) ? 0 : Infinity;
  }
  if (!Number.isFinite(x)) {
    if (x === -Infinity) {
      return pow(1 / x, -y);
    }
    return y < 0 ? 0 : Infinity;
  }
  if (y === 0.5) {
    return Math.sqrt(x);
  }
  if (y === -0.5) {
    return 1 / Math.sqrt(x);
  }
  let yi = Math.trunc(Math.abs(y));
  let yf = Math.abs(y) - yi;
  if (yf !== 0 && x < 0) {
    return NaN;
  }
  if (yi >= 2 ** 63) {
    if (x === -1) {
      return 1;
    }
    return Math.abs(x) < 1 === y > 0 ? 0 : Infinity;
  }
  let a1 = 1.0;
  let ae = 0;
  if (yf !== 0) {
    if (yf > 0.5) {
      yf--;
      yi++;
    }
    a1 = exp(yf * log(x));
  }
  let [x1, xe] = frexp(x);
  for (let i = BigInt(yi); i !== 0n; i >>= 1n) {
    if (xe < -(1 << 12) || 1 << 12 < xe) {
      ae += xe;
      break;
    }
    if ((i & 1n) === 1n) {
      a1 *= x1;
      ae += xe;
    }
    x1 *= x1;
    xe <<= 1;
    if (x1 < 0.5) {
      x1 += x1;
      xe--;
    }
  }
  if (y < 0) {
    a1 = 1 / a1;
    ae = -ae;
  }
  return ldexp(a1, ae);
}

// Go's math.Erfc (erf.go).
const erx = 8.45062911510467529297e-1;
const pp0 = 1.28379167095512558561e-1;
const pp1 = -3.2504210724700149937e-1;
const pp2 = -2.84817495755985104766e-2;
const pp3 = -5.77027029648944159157e-3;
const pp4 = -2.37630166566501626084e-5;
const qq1 = 3.97917223959155352819e-1;
const qq2 = 6.50222499887672944485e-2;
const qq3 = 5.08130628187576562776e-3;
const qq4 = 1.32494738004321644526e-4;
const qq5 = -3.9602282787753681232e-6;
const pa0 = -2.36211856075265944077e-3;
const pa1 = 4.14856118683748331666e-1;
const pa2 = -3.72207876035701323847e-1;
const pa3 = 3.18346619901161753674e-1;
const pa4 = -1.10894694282396677476e-1;
const pa5 = 3.54783043256182359371e-2;
const pa6 = -2.166375594868790843e-3;
const qa1 = 1.06420880400844228286e-1;
const qa2 = 5.40397917702171048937e-1;
const qa3 = 7.18286544141962662868e-2;
const qa4 = 1.26171219808761642112e-1;
const qa5 = 1.36370839120290507362e-2;
const qa6 = 1.1984499846799107417e-2;
const ra0 = -9.86494403484714822705e-3;
const ra1 = -6.93858572707181764372e-1;
const ra2 = -1.05586262253232909814e1;
const ra3 = -6.23753324503260060396e1;
const ra4 = -1.62396669462573470355e2;
const ra5 = -1.84605092906711035994e2;
const ra6 = -8.12874355063065934246e1;
const ra7 = -9.81432934416914548592;
const sa1 = 1.96512716674392571292e1;
const sa2 = 1.376577541435190426e2;
const sa3 = 4.34565877475229228821e2;
const sa4 = 6.45387271733267880336e2;
const sa5 = 4.29008140027567833386e2;
const sa6 = 1.08635005541779435134e2;
const sa7 = 6.57024977031928170135;
const sa8 = -6.04244152148580987438e-2;
const rb0 = -9.86494292470009928597e-3;
const rb1 = -7.99283237680523006574e-1;
const rb2 = -1.77579549177547519889e1;
const rb3 = -1.60636384855821916062e2;
const rb4 = -6.37566443368389627722e2;
const rb5 = -1.02509513161107724954e3;
const rb6 = -4.83519191608651397019e2;
const sb1 = 3.03380607434824582924e1;
const sb2 = 3.25792512996573918826e2;
const sb3 = 1.53672958608443695994e3;
const sb4 = 3.19985821950859553908e3;
const sb5 = 2.55305040643316442583e3;
const sb6 = 4.74528541206955367215e2;
const sb7 = -2.24409524465858183362e1;
const TINY = 2 ** -56;
const ERFC_SPLIT = 20 / 7; // Go's 1/0.35 constant, evaluated exactly and rounded

function erfc(x) {
  if (Number.isNaN(x)) {
    return NaN;
  }
  if (x === Infinity) {
    return 0;
  }
  if (x === -Infinity) {
    return 2;
  }
  let sign = false;
  if (x < 0) {
    x = -x;
    sign = true;
  }
  if (x < 0.84375) {
    let temp;
    if (x < TINY) {
      temp = x;
    } else {
      const z = x * x;
      const r = pp0 + z * (pp1 + z * (pp2 + z * (pp3 + z * pp4)));
      const s = 1 + z * (qq1 + z * (qq2 + z * (qq3 + z * (qq4 + z * qq5))));
      const y = r / s;
      if (x < 0.25) {
        temp = x + x * y;
      } else {
        temp = 0.5 + (x * y + (x - 0.5));
      }
    }
    return sign ? 1 + temp : 1 - temp;
  }
  if (x < 1.25) {
    const s = x - 1;
    const P = pa0 + s * (pa1 + s * (pa2 + s * (pa3 + s * (pa4 + s * (pa5 + s * pa6)))));
    const Q = 1 + s * (qa1 + s * (qa2 + s * (qa3 + s * (qa4 + s * (qa5 + s * qa6)))));
    return sign ? 1 + erx + P / Q : 1 - erx - P / Q;
  }
  if (x < 28) {
    const s = 1 / (x * x);
    let R;
    let S;
    if (x < ERFC_SPLIT) {
      R = ra0 + s * (ra1 + s * (ra2 + s * (ra3 + s * (ra4 + s * (ra5 + s * (ra6 + s * ra7))))));
      S = 1 + s * (sa1 + s * (sa2 + s * (sa3 + s * (sa4 + s * (sa5 + s * (sa6 + s * (sa7 + s * sa8)))))));
    } else {
      if (sign && x > 6) {
        return 2;
      }
      R = rb0 + s * (rb1 + s * (rb2 + s * (rb3 + s * (rb4 + s * (rb5 + s * rb6)))));
      S = 1 + s * (sb1 + s * (sb2 + s * (sb3 + s * (sb4 + s * (sb5 + s * (sb6 + s * sb7))))));
    }
    const z = fromBits(bits(x) & 0xffffffff00000000n);
    const r = exp(-z * z - 0.5625) * exp((z - x) * (z + x) + R / S);
    return sign ? 2 - r / x : r / x;
  }
  return sign ? 2 : 0;
}

// Go's math.Round: half away from zero.
function round(x) {
  const t = Math.trunc(x);
  if (Math.abs(x - t) >= 0.5) {
    return t + (x < 0 ? -1 : 1);
  }
  return t;
}

module.exports = { sin, pow, log, log10, log2, exp, erfc, round, fma, frexp, ldexp };
