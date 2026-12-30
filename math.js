"use strict";

const TrapMath = (() => {
  function gcd(a, b) {
    a = a < 0n ? -a : a;
    b = b < 0n ? -b : b;
    while (b) [a, b] = [b, a % b];
    return a;
  }

  // Every field element is (u + vω)/d in lowest terms, with d positive.
  function element(u, v = 0n, d = 1n) {
    if (!d) throw new RangeError("A denominator must be nonzero.");
    if (d < 0n) return element(-u, -v, -d);
    const g = gcd(gcd(u, v), d);
    return { u: u / g, v: v / g, d: d / g };
  }

  function fraction(n, d) {
    const r = element(n, 0n, d);
    return { n: r.u, d: r.d };
  }

  function parseFraction(input) {
    const s = input.trim().replaceAll("−", "-");
    const pair = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/.exec(s);
    if (pair) return fraction(BigInt(pair[1]), BigInt(pair[2]));
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) {
      throw new RangeError("Enter an integer, fraction, or decimal in each box.");
    }
    const [whole, decimals = ""] = s.replace(/^[+-]/, "").split(".");
    const sign = s.startsWith("-") ? -1n : 1n;
    return fraction(sign * BigInt(whole + decimals), 10n ** BigInt(decimals.length));
  }

  function fromFractions(u, v) {
    const d = u.d / gcd(u.d, v.d) * v.d;
    return element(u.n * (d / u.d), v.n * (d / v.d), d);
  }

  function parseCoordinates(u, v) {
    return fromFractions(parseFraction(u), parseFraction(v));
  }

  function equal(a, b) {
    return a.u === b.u && a.v === b.v && a.d === b.d;
  }

  // Yield between chunks so a new field choice can cancel a long factorization.
  async function isNegativeSquarefree(m, active = () => true) {
    if (m >= 0n) return false;
    let rest = -m;
    let count = 0;
    for (let p = 2n; p * p <= rest; p += p === 2n ? 1n : 2n) {
      if (rest % p === 0n) {
        rest /= p;
        if (rest % p === 0n) return false;
      }
      if (++count === 12000) {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (!active()) return false;
        count = 0;
      }
    }
    return true;
  }

  function fieldFor(m) {
    const half = (m % 4n + 4n) % 4n === 1n;
    return {
      m, trace: half ? 1n : 0n, norm: half ? (1n - m) / 4n : -m,
      shift: half ? 0.5 : 0, height: Math.sqrt(Number(-m)) / (half ? 2 : 1),
    };
  }

  function defaultSeed(field) {
    // At −15 the half/half seed is on the cover boundary. The circumcenter
    // of 0, 1, ω is strictly inside the small triangular gap.
    return field.m === -15n ? element(4n, 7n, 15n) : element(1n, 1n, 2n);
  }

  function subtract(a, b) {
    return element(a.u * b.d - b.u * a.d, a.v * b.d - b.v * a.d, a.d * b.d);
  }

  function multiply(f, a, b) {
    const vv = a.v * b.v;
    return element(a.u * b.u - f.norm * vv,
      a.u * b.v + a.v * b.u + f.trace * vv, a.d * b.d);
  }

  function normNumerator(f, a) {
    return a.u * a.u + f.trace * a.u * a.v + f.norm * a.v * a.v;
  }

  function divide(f, a, b) {
    const norm = normNumerator(f, b);
    const inverse = element((b.u + f.trace * b.v) * b.d, -b.v * b.d, norm);
    return multiply(f, a, inverse);
  }

  function diskPosition(f, z) {
    const diff = normNumerator(f, z) - z.d * z.d;
    return diff < 0n ? "inside" : diff === 0n ? "boundary" : "outside";
  }

  function floorRatio(n, d) {
    return n < 0n ? -((-n + d - 1n) / d) : n / d;
  }

  function coverPosition(f, z) {
    if (z.d === 1n) return "lattice";
    const row = floorRatio(z.v, z.d);
    let result = "gap";
    // The smallest row height is √3/2. These four rows include every
    // disk that could reach z, and only the nearest center per row matters.
    for (let b = row - 1n; b <= row + 2n; b++) {
      const v = z.v - b * z.d;
      const a = floorRatio(2n * z.u + f.trace * v + z.d, 2n * z.d);
      const position = diskPosition(f, element(z.u - a * z.d, v, z.d));
      if (position === "inside") return "inside";
      if (position === "boundary") result = "boundary";
    }
    return result;
  }

  function exceptional(q) {
    return q.d === 1n && q.v === 0n && q.u >= -1n && q.u <= 1n;
  }

  class Game {
    constructor(field, seed, pair = null) {
      this.field = field;
      this.seed = seed;
      this.a = pair?.a ?? element(seed.u, seed.v);
      this.b = pair?.b ?? element(seed.d);
      this.seedPosition = coverPosition(field, seed);
      this.moves = [];
    }

    get finished() {
      return this.point.d === 1n;
    }

    get point() {
      return this.moves.at(-1)?.after ?? this.seed;
    }

    preview(q, allowExceptional = true) {
      if (this.finished) throw new Error("This sequence has terminated.");
      if (q.d !== 1n) throw new Error("A quotient needs two integer coefficients.");
      if (exceptional(q) && !allowExceptional) {
        throw new Error("Enable “Allow 0, ±1” to choose this quotient.");
      }
      const last = this.moves.at(-1);
      const dividend = last?.divisor ?? this.a;
      const divisor = last?.remainder ?? this.b;
      const remainder = subtract(multiply(this.field, divisor, q), dividend);
      const after = divide(this.field, divisor, remainder);
      return { q, before: this.point, after, dividend, divisor, remainder };
    }

    play(q, allowExceptional = true) {
      const move = this.preview(q, allowExceptional);
      this.moves.push(move);
      return move;
    }

    undo() {
      return this.moves.pop();
    }
  }

  // Convert only for plotting or an explicitly approximate readout. Even when
  // both integers overflow binary64 their quotient can be near the origin.
  function toNumber(n, d) {
    const top = Number(n), bottom = Number(d);
    if (Number.isFinite(top) && Number.isFinite(bottom)) return top / bottom;
    if (!n) return 0;
    const numerator = (n < 0n ? -n : n).toString(), denominator = d.toString();
    const leading = s => Number(s.slice(0, 16)) / 10 ** (Math.min(16, s.length) - 1);
    const magnitude = leading(numerator) / leading(denominator);
    return (n < 0n ? -1 : 1) * Number(magnitude + "e" + (numerator.length - denominator.length));
  }

  function cartesian(f, z) {
    return {
      x: toNumber(2n * z.u + f.trace * z.v, 2n * z.d),
      y: z.v === 0n ? 0 : toNumber(z.v, z.d) * f.height,
    };
  }

  function coefficientAt(value, scale) {
    // Favor a simple fraction when it is indistinguishable at this zoom.
    for (const d of [1, 2, 3, 4, 5, 6, 8, 10, 12, 16]) {
      const n = Math.round(value * d);
      if (Math.abs(value - n / d) * scale <= 0.4) return fraction(BigInt(n), BigInt(d));
    }
    const digits = Math.min(16, Math.max(0, Math.ceil(Math.log10(scale * 2))));
    return parseFraction(value.toFixed(digits));
  }

  function seedAt(f, x, y, scale) {
    const v = y / f.height;
    return fromFractions(coefficientAt(x - f.shift * v, scale),
      coefficientAt(v, scale * Math.hypot(f.shift, f.height)));
  }

  function fractionText(n, d) {
    const r = fraction(n, d);
    return String(r.n) + (r.d === 1n ? "" : "/" + r.d);
  }

  function format(z, f, mode) {
    const cart = mode === "cartesian";
    const real = cart ? fraction(2n * z.u + f.trace * z.v, 2n * z.d) : fraction(z.u, z.d);
    const imag = fraction(z.v, z.d * (cart ? 1n + f.trace : 1n));
    const text = real.n ? fractionText(real.n, real.d).replace("-", "−") : "";
    if (!imag.n) return text || "0";
    const unit = cart ? (f.m === -1n ? "i" : "i√" + (-f.m)) : "ω";
    const n = imag.n < 0n ? -imag.n : imag.n;
    const term = (n === 1n ? "" : String(n)) + unit + (imag.d === 1n ? "" : "/" + imag.d);
    if (!text) return (imag.n < 0n ? "−" : "") + term;
    return text + (imag.n < 0n ? " − " : " + ") + term;
  }

  function approximate(f, z) {
    const { x, y } = cartesian(f, z);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return "";
    const fmt = n => (Math.abs(n) >= 1e7 || (n !== 0 && Math.abs(n) < 0.0001)
      ? n.toExponential(3) : n.toFixed(4)).replaceAll("-", "−");
    return "≈ " + fmt(x) + (y < 0 ? " − " : " + ") + fmt(Math.abs(y)) + "i";
  }

  function divisionText(f, move, mode) {
    const fmt = z => format(z, f, mode);
    const group = s => s.startsWith("−") || s.includes(" + ") || s.includes(" − ") ? "(" + s + ")" : s;
    const product = group(fmt(move.divisor)) + " · " + group(fmt(move.q));
    const remainder = move.remainder;
    const tail = remainder && (remainder.u || remainder.v) ? " − " + group(fmt(remainder)) : "";
    return fmt(move.dividend) + " = " + product + tail;
  }

  const sub = index => String(index).replace(/\d/g, d => "₀₁₂₃₄₅₆₇₈₉"[Number(d)]);
  return { element, parseFraction, parseCoordinates, equal, fieldFor, isNegativeSquarefree,
    defaultSeed, subtract, multiply, divide, diskPosition, coverPosition, exceptional,
    Game, cartesian, seedAt, fractionText, format, approximate, divisionText, sub };
})();

if (typeof module !== "undefined" && module.exports) module.exports = TrapMath;
