/**
 * Color utility functions for HSB to CIELAB conversion and CIEDE2000 distance calculation.
 */

export interface HSB {
  h: number; // 0-360
  s: number; // 0-100
  b: number; // 0-100
}

export interface RGB {
  r: number; // 0-255
  g: number; // 0-255
  b: number; // 0-255
}

export interface XYZ {
  x: number;
  y: number;
  z: number;
}

export interface LAB {
  l: number;
  a: number;
  b: number;
}

/**
 * Converts HSB to RGB.
 */
export function hsbToRgb(hsb: HSB): RGB {
  const h = hsb.h / 360;
  const s = hsb.s / 100;
  const v = hsb.b / 100;

  let r = 0, g = 0, b = 0;

  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);

  switch (i % 6) {
    case 0: r = v; g = t; b = p; break;
    case 1: r = q; g = v; b = p; break;
    case 2: r = p; g = v; b = t; break;
    case 3: r = p; g = q; b = v; break;
    case 4: r = t; g = p; b = v; break;
    case 5: r = v; g = p; b = q; break;
  }

  return {
    r: Math.round(r * 255),
    g: Math.round(g * 255),
    b: Math.round(b * 255)
  };
}

/**
 * Converts RGB to XYZ.
 */
export function rgbToXyz(rgb: RGB): XYZ {
  let r = rgb.r / 255;
  let g = rgb.g / 255;
  let b = rgb.b / 255;

  r = r > 0.04045 ? Math.pow((r + 0.055) / 1.055, 2.4) : r / 12.92;
  g = g > 0.04045 ? Math.pow((g + 0.055) / 1.055, 2.4) : g / 12.92;
  b = b > 0.04045 ? Math.pow((b + 0.055) / 1.055, 2.4) : b / 12.92;

  r *= 100;
  g *= 100;
  b *= 100;

  // D65 illuminant
  const x = r * 0.4124 + g * 0.3576 + b * 0.1805;
  const y = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const z = r * 0.0193 + g * 0.1192 + b * 0.9505;

  return { x, y, z };
}

/**
 * Converts XYZ to CIELAB.
 */
export function xyzToLab(xyz: XYZ): LAB {
  // D65 reference white
  const xn = 95.047;
  const yn = 100.0;
  const zn = 108.883;

  let x = xyz.x / xn;
  let y = xyz.y / yn;
  let z = xyz.z / zn;

  const f = (t: number) => (t > 0.008856 ? Math.pow(t, 1 / 3) : 7.787 * t + 16 / 116);

  x = f(x);
  y = f(y);
  z = f(z);

  const l = 116 * y - 16;
  const a = 500 * (x - y);
  const b = 200 * (y - z);

  return { l, a, b };
}

/**
 * Converts HSB to CIELAB.
 */
export function hsbToLab(hsb: HSB): LAB {
  return xyzToLab(rgbToXyz(hsbToRgb(hsb)));
}

/**
 * Calculates CIEDE2000 distance between two LAB colors.
 */
export function deltaE2000(lab1: LAB, lab2: LAB): number {
  const L1 = lab1.l;
  const a1 = lab1.a;
  const b1 = lab1.b;
  const L2 = lab2.l;
  const a2 = lab2.a;
  const b2 = lab2.b;

  const kL = 1;
  const kC = 1;
  const kH = 1;

  const degToRad = (deg: number) => (deg * Math.PI) / 180;
  const radToDeg = (rad: number) => (rad * 180) / Math.PI;

  const C1 = Math.sqrt(a1 * a1 + b1 * b1);
  const C2 = Math.sqrt(a2 * a2 + b2 * b2);

  const avgC = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Math.pow(avgC, 7) / (Math.pow(avgC, 7) + Math.pow(25, 7))));

  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;

  const C1p = Math.sqrt(a1p * a1p + b1 * b1);
  const C2p = Math.sqrt(a2p * a2p + b2 * b2);

  const h1p = C1p === 0 ? 0 : (radToDeg(Math.atan2(b1, a1p)) + 360) % 360;
  const h2p = C2p === 0 ? 0 : (radToDeg(Math.atan2(b2, a2p)) + 360) % 360;

  const dLp = L2 - L1;
  const dCp = C2p - C1p;

  let dhp = 0;
  if (C1p * C2p !== 0) {
    if (Math.abs(h2p - h1p) <= 180) {
      dhp = h2p - h1p;
    } else if (h2p - h1p > 180) {
      dhp = h2p - h1p - 360;
    } else if (h2p - h1p < -180) {
      dhp = h2p - h1p + 360;
    }
  }

  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(degToRad(dhp / 2));

  const avgLp = (L1 + L2) / 2;
  const avgCp = (C1p + C2p) / 2;

  let avghp = 0;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) {
      avghp = (h1p + h2p) / 2;
    } else if (h1p + h2p < 360) {
      avghp = (h1p + h2p + 360) / 2;
    } else if (h1p + h2p >= 360) {
      avghp = (h1p + h2p - 360) / 2;
    }
  }

  const T = 1 - 0.17 * Math.cos(degToRad(avghp - 30)) +
            0.24 * Math.cos(degToRad(2 * avghp)) +
            0.32 * Math.cos(degToRad(3 * avghp + 6)) -
            0.20 * Math.cos(degToRad(4 * avghp - 63));

  const dTheta = 30 * Math.exp(-Math.pow((avghp - 275) / 25, 2));
  const RC = 2 * Math.sqrt(Math.pow(avgCp, 7) / (Math.pow(avgCp, 7) + Math.pow(25, 7)));
  const SL = 1 + (0.015 * Math.pow(avgLp - 50, 2)) / Math.sqrt(20 + Math.pow(avgLp - 50, 2));
  const SC = 1 + 0.045 * avgCp;
  const SH = 1 + 0.015 * avgCp * T;
  const RT = -Math.sin(degToRad(2 * dTheta)) * RC;

  const dE = Math.sqrt(
    Math.pow(dLp / (kL * SL), 2) +
    Math.pow(dCp / (kC * SC), 2) +
    Math.pow(dHp / (kH * SH), 2) +
    RT * (dCp / (kC * SC)) * (dHp / (kH * SH))
  );

  return dE;
}

/**
 * Calculates the final score based on the provided engine logic.
 */
export function calculateScore(target: HSB, guess: HSB) {
  const labTarget = hsbToLab(target);
  const labGuess = hsbToLab(guess);

  // Step A: Perceptual Distance
  const deltaE = deltaE2000(labTarget, labGuess);

  // Step B: Base Score Mapping
  const baseScore = 10 / (1 + Math.pow(deltaE / 25.25, 1.55));

  // Step C: Hue Recovery
  const hueDiff = Math.min(Math.abs(target.h - guess.h), 360 - Math.abs(target.h - guess.h));
  const hueAcc = Math.max(0, 1 - Math.pow(hueDiff / 25, 1.5));
  const avgSat = (target.s + guess.s) / 2;
  const satWeightRecovery = Math.min(1, avgSat / 30);
  const recovery = (10 - baseScore) * hueAcc * satWeightRecovery * 0.25;

  // Step D: Hue Penalty
  const penFactor = Math.max(0, (hueDiff - 30) / 150);
  const satWeightPenalty = Math.min(1, avgSat / 40);
  const penalty = baseScore * penFactor * satWeightPenalty * 0.15;

  // Final Output Logic
  const finalScore = Math.min(10, Math.max(0, baseScore + recovery - penalty));

  let feedback = "";
  if (finalScore >= 9.5) feedback = "Eagle eye!";
  else if (finalScore >= 8.5) feedback = "Impressive!";
  else if (finalScore >= 7.0) feedback = "Great job!";
  else if (finalScore >= 5.0) feedback = "Not bad.";
  else if (finalScore >= 3.0) feedback = "Getting there.";
  else feedback = "Were you even looking?";

  return {
    deltaE: Number(deltaE.toFixed(2)),
    baseScore: Number(baseScore.toFixed(2)),
    adjustments: {
      recovery: Number(recovery.toFixed(2)),
      penalty: Number(penalty.toFixed(2))
    },
    finalScore: Number(finalScore.toFixed(2)),
    feedback
  };
}

/**
 * Generates a random HSB color.
 */
export function getRandomHSB(): HSB {
  return {
    h: Math.floor(Math.random() * 360),
    s: 30 + Math.floor(Math.random() * 70), // Avoid too desaturated colors
    b: 30 + Math.floor(Math.random() * 70)  // Avoid too dark colors
  };
}

/**
 * Converts HSB to CSS string.
 */
export function hsbToCss(hsb: HSB): string {
  return `hsl(${hsb.h}, ${hsb.s}%, ${hsb.b}%)`;
}
