/**
 * CIEDE2000 colour-difference maths.
 *
 * Pure TypeScript (no `sharp`, no storage) so it can run in tests and in the
 * proof report. sRGB is interpreted as IEC 61966-2-1, XYZ as D65 with the
 * standard 2° observer, and Lab values follow the CIELAB convention.
 *
 * Formula reference: Sharma, Wu & Dalal, "The CIEDE2000 Color-Difference
 * Formula: Implementation Notes, Supplementary Test Data, and Mathematical
 * Observations" (2005), with kL = kC = kH = 1.
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Lab {
  L: number;
  a: number;
  b: number;
}

export interface DeltaEStats {
  mean: number;
  p95: number;
  max: number;
  samples: number;
}

const D65_X = 0.95047;
const D65_Y = 1.0;
const D65_Z = 1.08883;

const LAB_EPSILON = 216 / 24389; // (6/29)^3
const LAB_KAPPA = 24389 / 27; // (29/3)^3

const POW25_7 = 25 ** 7;
const DEG_TO_RAD = Math.PI / 180;

/** sRGB 8-bit channel -> linear light, precomputed for the common case. */
const LINEAR_LUT = new Float64Array(256);
for (let value = 0; value < 256; value += 1) {
  const channel = value / 255;
  LINEAR_LUT[value] = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function linearize(channel: number): number {
  if (Number.isInteger(channel) && channel >= 0 && channel <= 255) {
    return LINEAR_LUT[channel] as number;
  }
  const normalized = Math.min(1, Math.max(0, channel / 255));
  return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

function labF(value: number): number {
  return value > LAB_EPSILON ? Math.cbrt(value) : (LAB_KAPPA * value + 16) / 116;
}

/** Convert an sRGB triple (0..255 per channel) to CIELAB (D65). */
export function srgbToLab(rgb: Rgb): Lab;
export function srgbToLab(r: number, g: number, b: number): Lab;
export function srgbToLab(rOrRgb: number | Rgb, g = 0, b = 0): Lab {
  const r = typeof rOrRgb === 'number' ? rOrRgb : rOrRgb.r;
  const green = typeof rOrRgb === 'number' ? g : rOrRgb.g;
  const blue = typeof rOrRgb === 'number' ? b : rOrRgb.b;

  const linearR = linearize(r);
  const linearG = linearize(green);
  const linearB = linearize(blue);

  const x = 0.4124564 * linearR + 0.3575761 * linearG + 0.1804375 * linearB;
  const y = 0.2126729 * linearR + 0.7151522 * linearG + 0.072175 * linearB;
  const z = 0.0193339 * linearR + 0.119192 * linearG + 0.9503041 * linearB;

  const fx = labF(x / D65_X);
  const fy = labF(y / D65_Y);
  const fz = labF(z / D65_Z);

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

/**
 * CIEDE2000 difference between two Lab colours. Identical colours yield 0.
 * The result is unrounded.
 */
export function deltaE2000(lab1: Lab, lab2: Lab): number {
  return deltaE2000Values(lab1.L, lab1.a, lab1.b, lab2.L, lab2.a, lab2.b);
}

function deltaE2000Values(
  l1: number,
  a1: number,
  b1: number,
  l2: number,
  a2: number,
  b2: number,
): number {
  const c1 = Math.hypot(a1, b1);
  const c2 = Math.hypot(a2, b2);
  const cBar = (c1 + c2) / 2;
  const cBar7 = cBar ** 7;
  const g = 0.5 * (1 - Math.sqrt(cBar7 / (cBar7 + POW25_7)));

  const a1Prime = (1 + g) * a1;
  const a2Prime = (1 + g) * a2;
  const c1Prime = Math.hypot(a1Prime, b1);
  const c2Prime = Math.hypot(a2Prime, b2);

  let h1Prime = c1Prime === 0 ? 0 : Math.atan2(b1, a1Prime) / DEG_TO_RAD;
  if (h1Prime < 0) {
    h1Prime += 360;
  }
  let h2Prime = c2Prime === 0 ? 0 : Math.atan2(b2, a2Prime) / DEG_TO_RAD;
  if (h2Prime < 0) {
    h2Prime += 360;
  }

  const deltaLPrime = l2 - l1;
  const deltaCPrime = c2Prime - c1Prime;

  let deltaHPrime = 0;
  if (c1Prime * c2Prime !== 0) {
    deltaHPrime = h2Prime - h1Prime;
    if (deltaHPrime > 180) {
      deltaHPrime -= 360;
    } else if (deltaHPrime < -180) {
      deltaHPrime += 360;
    }
  }
  const deltaHPrimeBar =
    2 * Math.sqrt(c1Prime * c2Prime) * Math.sin((deltaHPrime / 2) * DEG_TO_RAD);

  const lBarPrime = (l1 + l2) / 2;
  const cBarPrime = (c1Prime + c2Prime) / 2;

  let hBarPrime: number;
  if (c1Prime * c2Prime === 0) {
    hBarPrime = h1Prime + h2Prime;
  } else {
    const sum = h1Prime + h2Prime;
    if (Math.abs(h1Prime - h2Prime) <= 180) {
      hBarPrime = sum / 2;
    } else if (sum < 360) {
      hBarPrime = (sum + 360) / 2;
    } else {
      hBarPrime = (sum - 360) / 2;
    }
  }

  const t =
    1 -
    0.17 * Math.cos((hBarPrime - 30) * DEG_TO_RAD) +
    0.24 * Math.cos(2 * hBarPrime * DEG_TO_RAD) +
    0.32 * Math.cos((3 * hBarPrime + 6) * DEG_TO_RAD) -
    0.2 * Math.cos((4 * hBarPrime - 63) * DEG_TO_RAD);

  const deltaTheta = 30 * Math.exp(-(((hBarPrime - 275) / 25) ** 2));
  const cBarPrime7 = cBarPrime ** 7;
  const rc = 2 * Math.sqrt(cBarPrime7 / (cBarPrime7 + POW25_7));

  const lDelta = lBarPrime - 50;
  const sl = 1 + (0.015 * lDelta * lDelta) / Math.sqrt(20 + lDelta * lDelta);
  const sc = 1 + 0.045 * cBarPrime;
  const sh = 1 + 0.015 * cBarPrime * t;
  const rt = -Math.sin(2 * deltaTheta * DEG_TO_RAD) * rc;

  const lTerm = deltaLPrime / sl;
  const cTerm = deltaCPrime / sc;
  const hTerm = deltaHPrimeBar / sh;

  return Math.sqrt(lTerm * lTerm + cTerm * cTerm + hTerm * hTerm + rt * cTerm * hTerm);
}

/**
 * Compare two packed grayscale/RGB(A) buffers pixel by pixel.
 *
 * Alpha is ignored: only the colour channels participate (a 1-channel buffer is
 * treated as grey). Every pixel is sampled (callers keep renders <= 1024² so
 * this stays bounded).
 */
export interface CompareRgbOptions {
  /** Width and height let the comparison skip a resampling border. */
  width?: number;
  height?: number;
  /** Pixels to skip on every edge (default 0). */
  border?: number;
}

export function compareRgbBuffers(
  a: Uint8Array,
  b: Uint8Array,
  channels = 3,
  options: CompareRgbOptions = {},
): DeltaEStats {
  if (channels !== 1 && channels !== 3 && channels !== 4) {
    throw new Error('compareRgbBuffers: channels must be 1, 3 or 4');
  }
  if (a.length !== b.length) {
    throw new Error(`compareRgbBuffers: buffer lengths differ (${a.length} vs ${b.length})`);
  }
  const pixelCount = a.length / channels;
  if (!Number.isInteger(pixelCount)) {
    throw new Error('compareRgbBuffers: buffer length is not a whole number of pixels');
  }
  if (pixelCount === 0) {
    return { mean: 0, p95: 0, max: 0, samples: 0 };
  }

  const border = Math.max(0, Math.floor(options.border ?? 0));
  const width = options.width;
  const height = options.height;
  const skipsBorder = border > 0 && width !== undefined && height !== undefined;
  if (skipsBorder && width * height !== pixelCount) {
    throw new Error('compareRgbBuffers: width × height does not match the buffer size');
  }
  if (skipsBorder && (width <= border * 2 || height <= border * 2)) {
    return { mean: 0, p95: 0, max: 0, samples: 0 };
  }

  const sampleCount = skipsBorder ? (width - border * 2) * (height - border * 2) : pixelCount;
  const deltas = new Float64Array(sampleCount);
  let sum = 0;
  let maximum = 0;
  let sample = 0;

  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    if (skipsBorder) {
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      if (x < border || y < border || x >= width - border || y >= height - border) {
        continue;
      }
    }
    const offset = pixel * channels;
    let r1: number;
    let g1: number;
    let b1: number;
    let r2: number;
    let g2: number;
    let b2: number;
    if (channels === 1) {
      r1 = g1 = b1 = a[offset] as number;
      r2 = g2 = b2 = b[offset] as number;
    } else {
      r1 = a[offset] as number;
      g1 = a[offset + 1] as number;
      b1 = a[offset + 2] as number;
      r2 = b[offset] as number;
      g2 = b[offset + 1] as number;
      b2 = b[offset + 2] as number;
    }
    const lab1 = srgbToLab(r1, g1, b1);
    const lab2 = srgbToLab(r2, g2, b2);
    const delta = deltaE2000Values(lab1.L, lab1.a, lab1.b, lab2.L, lab2.a, lab2.b);
    deltas[sample] = delta;
    sample += 1;
    sum += delta;
    if (delta > maximum) {
      maximum = delta;
    }
  }

  // TypedArray#sort is numeric and in-place, which keeps the p95 exact without
  // converting a million samples to a boxed Array.
  deltas.sort();
  const p95Index = Math.min(sampleCount - 1, Math.ceil(sampleCount * 0.95) - 1);

  return {
    mean: sample === 0 ? 0 : sum / sample,
    p95: deltas[p95Index] as number,
    max: maximum,
    samples: sample,
  };
}
