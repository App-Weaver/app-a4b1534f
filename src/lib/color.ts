export interface Oklab {
  L: number;
  a: number;
  b: number;
}

export interface GridColor {
  solvedIndex: number;
  row: number;
  col: number;
  hex: string;
  oklab: Oklab;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function hexToRgb255(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function hexToSrgb(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb255(hex);
  return [r / 255, g / 255, b / 255];
}

export function srgbToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) =>
    Math.round(clamp01(v) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`.toUpperCase();
}

export function srgbChannelToLinear(c: number): number {
  const v = clamp01(c);
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

export function linearChannelToSrgb(c: number): number {
  const v = clamp01(c);
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

export function linearRgbToOklab(r: number, g: number, b: number): Oklab {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(Math.max(0, l));
  const m_ = Math.cbrt(Math.max(0, m));
  const s_ = Math.cbrt(Math.max(0, s));

  return {
    L: 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    a: 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  };
}

export function oklabToLinearRgb(ok: Oklab): [number, number, number] {
  const l_ = ok.L + 0.3963377774 * ok.a + 0.2158037573 * ok.b;
  const m_ = ok.L - 0.1055613458 * ok.a - 0.0638541728 * ok.b;
  const s_ = ok.L - 0.0894841775 * ok.a - 1.291485548 * ok.b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function hexToOklab(hex: string): Oklab {
  const [sr, sg, sb] = hexToSrgb(hex);
  return linearRgbToOklab(
    srgbChannelToLinear(sr),
    srgbChannelToLinear(sg),
    srgbChannelToLinear(sb),
  );
}

export function oklabToHex(ok: Oklab): string {
  const [lr, lg, lb] = oklabToLinearRgb(ok);
  return srgbToHex(
    linearChannelToSrgb(lr),
    linearChannelToSrgb(lg),
    linearChannelToSrgb(lb),
  );
}

export function oklchToOklab(L: number, C: number, hueDeg: number): Oklab {
  const rad = (hueDeg * Math.PI) / 180;
  return {
    L,
    a: C * Math.cos(rad),
    b: C * Math.sin(rad),
  };
}

export function oklchToHex(L: number, C: number, hueDeg: number): string {
  return oklabToHex(oklchToOklab(L, C, hueDeg));
}

export function oklabDistance(c1: Oklab, c2: Oklab): number {
  return Math.hypot(c1.L - c2.L, c1.a - c2.a, c1.b - c2.b);
}

export function isSleepSafeWarmHex(hex: string): boolean {
  const [r, g, b] = hexToRgb255(hex);
  // Prevent glaring whites and harsh neon blue/cyan spikes while allowing rich muted ceramic glazes
  if (b > 186) return false;
  if (b - r > 58) return false;
  if (g - r > 62 && b > 145) return false;
  if (r > 226 && g > 220 && b > 212) return false;
  return true;
}

export function interpolateGrid5x5(
  corners: [string, string, string, string],
): GridColor[] {
  const [tl, tr, bl, br] = corners.map(hexToOklab);
  const grid: GridColor[] = [];

  for (let row = 0; row < 5; row++) {
    const v = row / 4;
    for (let col = 0; col < 5; col++) {
      const u = col / 4;
      const wTL = (1 - v) * (1 - u);
      const wTR = (1 - v) * u;
      const wBL = v * (1 - u);
      const wBR = v * u;

      const ok: Oklab = {
        L: wTL * tl.L + wTR * tr.L + wBL * bl.L + wBR * br.L,
        a: wTL * tl.a + wTR * tr.a + wBL * bl.a + wBR * br.a,
        b: wTL * tl.b + wTR * tr.b + wBL * bl.b + wBR * br.b,
      };

      grid.push({
        solvedIndex: row * 5 + col,
        row,
        col,
        hex: oklabToHex(ok),
        oklab: ok,
      });
    }
  }

  return grid;
}

export function lerpHex(hexA: string, hexB: string, t: number): string {
  const clamped = clamp01(t);
  const [r1, g1, b1] = hexToSrgb(hexA);
  const [r2, g2, b2] = hexToSrgb(hexB);
  return srgbToHex(
    r1 + (r2 - r1) * clamped,
    g1 + (g2 - g1) * clamped,
    b1 + (b2 - b1) * clamped,
  );
}
