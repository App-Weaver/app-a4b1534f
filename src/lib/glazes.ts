import {
  hexToOklab,
  interpolateGrid5x5,
  isSleepSafeWarmHex,
  oklabDistance,
  oklchToHex,
} from "./color";

export interface GlazePalette {
  id: string;
  name: string;
  corners: [string, string, string, string];
  isStarter?: boolean;
  isDaily?: boolean;
  localDate?: string;
}

export interface TileItem {
  solvedIndex: number;
  hex: string;
  isCorner: boolean;
}

export const CORNER_INDICES = new Set([0, 4, 20, 24]);

export function orientCornersLightestToDarkest(
  corners: [string, string, string, string],
): [string, string, string, string] {
  const lightness = corners.map((hex) => hexToOklab(hex).L);

  let lightestIdx = 0;
  let darkestIdx = 0;
  for (let i = 1; i < 4; i++) {
    if (lightness[i] > lightness[lightestIdx]) lightestIdx = i;
    if (lightness[i] < lightness[darkestIdx]) darkestIdx = i;
  }

  const [c0, c1, c2, c3] = corners;

  // Preserve exact 2D gradient orientation via rigid board rotations when lightest & darkest are diagonally opposite
  if (lightestIdx === 0 && darkestIdx === 3) return [c0, c1, c2, c3];
  if (lightestIdx === 3 && darkestIdx === 0) return [c3, c2, c1, c0];
  if (lightestIdx === 1 && darkestIdx === 2) return [c1, c3, c0, c2];
  if (lightestIdx === 2 && darkestIdx === 1) return [c2, c0, c3, c1];

  // Fallback for any non-diagonal pair: place lightest top-left, darkest bottom-right
  const remaining = [0, 1, 2, 3].filter(
    (idx) => idx !== lightestIdx && idx !== darkestIdx,
  );
  return [
    corners[lightestIdx],
    corners[remaining[0]],
    corners[remaining[1]],
    corners[darkestIdx],
  ];
}

export const STARTER_GLAZES: GlazePalette[] = [
  {
    id: "hearth-and-clay",
    name: "Hearth & Clay",
    corners: orientCornersLightestToDarkest([
      "#9E4F3A",
      "#C7A882",
      "#38261E",
      "#8A663B",
    ]),
    isStarter: true,
  },
  {
    id: "celadon-mist",
    name: "Celadon Mist",
    corners: orientCornersLightestToDarkest([
      "#B8C7BA",
      "#7D9B8F",
      "#6B7356",
      "#21302A",
    ]),
    isStarter: true,
  },
  {
    id: "kiln-rose",
    name: "Kiln Rose",
    corners: orientCornersLightestToDarkest([
      "#9A5C5E",
      "#C5AE96",
      "#3B252E",
      "#844B39",
    ]),
    isStarter: true,
  },
  {
    id: "rainy-slate",
    name: "Rainy Slate",
    corners: orientCornersLightestToDarkest([
      "#C2BFB5",
      "#6E808D",
      "#7F6D63",
      "#222830",
    ]),
    isStarter: true,
  },
  {
    id: "tea-house",
    name: "Tea House",
    corners: orientCornersLightestToDarkest([
      "#5A6B4E",
      "#BFA98B",
      "#342921",
      "#8F6239",
    ]),
    isStarter: true,
  },
  {
    id: "dusk-wisteria",
    name: "Dusk Wisteria",
    corners: orientCornersLightestToDarkest([
      "#C6B9C3",
      "#88708C",
      "#8F636B",
      "#2C2130",
    ]),
    isStarter: true,
  },
  {
    id: "saffron-and-cedar",
    name: "Saffron & Cedar",
    corners: orientCornersLightestToDarkest([
      "#CEC09B",
      "#B88B49",
      "#94523A",
      "#2F221A",
    ]),
    isStarter: true,
  },
  {
    id: "tidepool-ash",
    name: "Tidepool Ash",
    corners: orientCornersLightestToDarkest([
      "#C3BDA6",
      "#547A7B",
      "#82684B",
      "#1E2A2D",
    ]),
    isStarter: true,
  },
  {
    id: "mulberry-kiln",
    name: "Mulberry Kiln",
    corners: orientCornersLightestToDarkest([
      "#C9B4AD",
      "#944F61",
      "#975A3E",
      "#301D24",
    ]),
    isStarter: true,
  },
  {
    id: "bamboo-and-iron",
    name: "Bamboo & Iron",
    corners: orientCornersLightestToDarkest([
      "#C5C4AE",
      "#788B59",
      "#826845",
      "#252922",
    ]),
    isStarter: true,
  },
];

export function hashStringToSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAME_ADJECTIVES = [
  "Smoked",
  "Toasted",
  "Quiet",
  "Burnished",
  "Kiln",
  "Dusk",
  "Warm",
  "Weathered",
  "Spiced",
  "Cinder",
  "Hearth",
  "Velvet",
  "Amber",
  "Roasted",
  "Muted",
  "Earthen",
  "Misty",
  "Rainy",
  "Twilight",
  "Midnight",
];

const NAME_MATERIALS = [
  "Fig",
  "Ochre",
  "Terracotta",
  "Cedar",
  "Oat",
  "Plum",
  "Moss",
  "Copper",
  "Chestnut",
  "Clay",
  "Ash",
  "Umber",
  "Celadon",
  "Jade",
  "Slate",
  "Wisteria",
  "Heather",
  "Tidepool",
  "Driftwood",
  "Mulberry",
  "Saffron",
  "Matcha",
  "Pewter",
  "Aubergine",
  "Linen",
  "Indigo",
  "Sandalwood",
  "Parchment",
];

interface CornerRole {
  LMin: number;
  LMax: number;
  CMin: number;
  CMax: number;
  hueRanges: [number, number][];
}

// 10 rich, sleep-safe ceramic glaze archetypes spanning warm clays, celadons, slates, wisterias, teals & saffrons
const CORNER_ARCHETYPES: [CornerRole, CornerRole, CornerRole, CornerRole][] = [
  // 1. Terracotta / Oat / Espresso / Ochre
  [
    { LMin: 0.69, LMax: 0.77, CMin: 0.032, CMax: 0.068, hueRanges: [[65, 92]] },
    { LMin: 0.48, LMax: 0.58, CMin: 0.075, CMax: 0.125, hueRanges: [[24, 48]] },
    { LMin: 0.48, LMax: 0.58, CMin: 0.06, CMax: 0.105, hueRanges: [[62, 88]] },
    { LMin: 0.24, LMax: 0.33, CMin: 0.02, CMax: 0.048, hueRanges: [[30, 62]] },
  ],
  // 2. Celadon Mist / Jade / Moss Stone / Deep Pine
  [
    { LMin: 0.71, LMax: 0.78, CMin: 0.02, CMax: 0.048, hueRanges: [[135, 168]] },
    { LMin: 0.53, LMax: 0.63, CMin: 0.038, CMax: 0.075, hueRanges: [[155, 195]] },
    { LMin: 0.46, LMax: 0.56, CMin: 0.04, CMax: 0.078, hueRanges: [[102, 136]] },
    { LMin: 0.23, LMax: 0.31, CMin: 0.02, CMax: 0.045, hueRanges: [[148, 185]] },
  ],
  // 3. Rainy Slate / Misty Linen / Pewter / Midnight Ink
  [
    { LMin: 0.71, LMax: 0.78, CMin: 0.012, CMax: 0.032, hueRanges: [[70, 115]] },
    { LMin: 0.49, LMax: 0.6, CMin: 0.032, CMax: 0.065, hueRanges: [[215, 250]] },
    { LMin: 0.47, LMax: 0.57, CMin: 0.025, CMax: 0.055, hueRanges: [[35, 72]] },
    { LMin: 0.23, LMax: 0.31, CMin: 0.018, CMax: 0.042, hueRanges: [[225, 260]] },
  ],
  // 4. Dusk Wisteria / Lilac Clay / Dusty Rose / Deep Aubergine
  [
    { LMin: 0.7, LMax: 0.77, CMin: 0.018, CMax: 0.044, hueRanges: [[315, 355]] },
    { LMin: 0.48, LMax: 0.59, CMin: 0.045, CMax: 0.085, hueRanges: [[295, 332]] },
    { LMin: 0.47, LMax: 0.58, CMin: 0.055, CMax: 0.095, hueRanges: [[350, 360], [0, 22]] },
    { LMin: 0.23, LMax: 0.32, CMin: 0.025, CMax: 0.058, hueRanges: [[305, 345]] },
  ],
  // 5. Tidepool Ash / Driftwood / Muted Teal / Deep Abyss
  [
    { LMin: 0.7, LMax: 0.77, CMin: 0.024, CMax: 0.052, hueRanges: [[78, 108]] },
    { LMin: 0.46, LMax: 0.57, CMin: 0.045, CMax: 0.082, hueRanges: [[188, 220]] },
    { LMin: 0.47, LMax: 0.57, CMin: 0.055, CMax: 0.092, hueRanges: [[55, 86]] },
    { LMin: 0.22, LMax: 0.31, CMin: 0.02, CMax: 0.046, hueRanges: [[195, 228]] },
  ],
  // 6. Saffron & Cedar / Buttermilk / Honey / Dark Walnut
  [
    { LMin: 0.72, LMax: 0.79, CMin: 0.042, CMax: 0.075, hueRanges: [[82, 104]] },
    { LMin: 0.58, LMax: 0.67, CMin: 0.08, CMax: 0.125, hueRanges: [[66, 88]] },
    { LMin: 0.45, LMax: 0.55, CMin: 0.075, CMax: 0.118, hueRanges: [[28, 50]] },
    { LMin: 0.23, LMax: 0.32, CMin: 0.022, CMax: 0.05, hueRanges: [[42, 70]] },
  ],
  // 7. Mulberry Kiln / Blush Cream / Muted Berry / Espresso Fig
  [
    { LMin: 0.7, LMax: 0.77, CMin: 0.025, CMax: 0.055, hueRanges: [[22, 52]] },
    { LMin: 0.46, LMax: 0.56, CMin: 0.07, CMax: 0.112, hueRanges: [[348, 360], [0, 14]] },
    { LMin: 0.48, LMax: 0.58, CMin: 0.07, CMax: 0.11, hueRanges: [[34, 58]] },
    { LMin: 0.22, LMax: 0.31, CMin: 0.028, CMax: 0.058, hueRanges: [[335, 360]] },
  ],
  // 8. Bamboo & Iron / Rice Paper / Matcha / Charcoal Moss
  [
    { LMin: 0.71, LMax: 0.78, CMin: 0.022, CMax: 0.05, hueRanges: [[90, 118]] },
    { LMin: 0.52, LMax: 0.62, CMin: 0.055, CMax: 0.095, hueRanges: [[112, 142]] },
    { LMin: 0.46, LMax: 0.56, CMin: 0.05, CMax: 0.088, hueRanges: [[60, 88]] },
    { LMin: 0.23, LMax: 0.31, CMin: 0.015, CMax: 0.04, hueRanges: [[110, 148]] },
  ],
  // 9. Twilight Indigo / Warm Sand / Dusty Violet / Deep Slate
  [
    { LMin: 0.69, LMax: 0.77, CMin: 0.026, CMax: 0.056, hueRanges: [[55, 82]] },
    { LMin: 0.44, LMax: 0.55, CMin: 0.042, CMax: 0.076, hueRanges: [[245, 282]] },
    { LMin: 0.47, LMax: 0.57, CMin: 0.052, CMax: 0.09, hueRanges: [[16, 40]] },
    { LMin: 0.22, LMax: 0.31, CMin: 0.022, CMax: 0.048, hueRanges: [[240, 275]] },
  ],
  // 10. Canyon Coral / Pale Apricot / Sage Clay / Mahogany
  [
    { LMin: 0.71, LMax: 0.78, CMin: 0.036, CMax: 0.07, hueRanges: [[48, 72]] },
    { LMin: 0.54, LMax: 0.64, CMin: 0.078, CMax: 0.12, hueRanges: [[24, 46]] },
    { LMin: 0.48, LMax: 0.58, CMin: 0.035, CMax: 0.068, hueRanges: [[135, 175]] },
    { LMin: 0.24, LMax: 0.32, CMin: 0.03, CMax: 0.06, hueRanges: [[20, 44]] },
  ],
];

function sampleRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function sampleHue(rng: () => number, ranges: [number, number][]): number {
  const picked = ranges[Math.floor(rng() * ranges.length)];
  return sampleRange(rng, picked[0], picked[1]);
}

export function validateGlazeCorners(
  corners: [string, string, string, string],
): boolean {
  if (!corners.every(isSleepSafeWarmHex)) return false;

  const cornerLabs = corners.map(hexToOklab);
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      if (oklabDistance(cornerLabs[i], cornerLabs[j]) < 0.165) {
        return false;
      }
    }
  }

  const grid = interpolateGrid5x5(corners);
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      const idx = r * 5 + c;
      if (!isSleepSafeWarmHex(grid[idx].hex)) return false;
      if (c < 4) {
        const right = grid[r * 5 + (c + 1)];
        if (oklabDistance(grid[idx].oklab, right.oklab) < 0.032) return false;
      }
      if (r < 4) {
        const down = grid[(r + 1) * 5 + c];
        if (oklabDistance(grid[idx].oklab, down.oklab) < 0.032) return false;
      }
    }
  }

  return true;
}

function cornersTooSimilar(
  a: [string, string, string, string],
  b: [string, string, string, string],
): boolean {
  const aLabs = a.map(hexToOklab);
  const bLabs = b.map(hexToOklab);
  let total = 0;
  for (let i = 0; i < 4; i++) {
    total += oklabDistance(aLabs[i], bLabs[i]);
  }
  return total / 4 < 0.095;
}

function pickGlazeName(rng: () => number, excludeName?: string): string {
  for (let attempt = 0; attempt < 24; attempt++) {
    const usePair = rng() < 0.45;
    let candidate: string;
    if (usePair) {
      const m1 = NAME_MATERIALS[Math.floor(rng() * NAME_MATERIALS.length)];
      let m2 = NAME_MATERIALS[Math.floor(rng() * NAME_MATERIALS.length)];
      if (m2 === m1) {
        m2 = NAME_MATERIALS[(NAME_MATERIALS.indexOf(m1) + 5) % NAME_MATERIALS.length];
      }
      candidate = `${m1} & ${m2}`;
    } else {
      const adj = NAME_ADJECTIVES[Math.floor(rng() * NAME_ADJECTIVES.length)];
      const mat = NAME_MATERIALS[Math.floor(rng() * NAME_MATERIALS.length)];
      candidate = `${adj} ${mat}`;
    }
    if (candidate !== excludeName) {
      return candidate;
    }
  }
  return "Kiln Stoneware";
}

export function generateProceduralGlaze(options?: {
  seed?: number;
  previousName?: string;
  previousCorners?: [string, string, string, string];
  isDaily?: boolean;
  localDate?: string;
}): GlazePalette {
  const seed =
    options?.seed ??
    Math.floor(Math.random() * 0xffffffff) ^ (Date.now() & 0xffffffff);
  const rng = mulberry32(seed);

  let corners: [string, string, string, string] = orientCornersLightestToDarkest([
    "#C2A686",
    "#8E4B39",
    "#8C693D",
    "#33241E",
  ]);

  for (let attempt = 0; attempt < 180; attempt++) {
    const archetype =
      CORNER_ARCHETYPES[Math.floor(rng() * CORNER_ARCHETYPES.length)];
    // Swap the two mid-tone corners (1 and 2) half the time for fresh diagonal flow
    const order = rng() < 0.5 ? [0, 1, 2, 3] : [0, 2, 1, 3];

    const rawCandidate = order.map((roleIdx) => {
      const role = archetype[roleIdx];
      const L = sampleRange(rng, role.LMin, role.LMax);
      const C = sampleRange(rng, role.CMin, role.CMax);
      const H = sampleHue(rng, role.hueRanges);
      return oklchToHex(L, C, H);
    }) as [string, string, string, string];

    const candidate = orientCornersLightestToDarkest(rawCandidate);

    if (!validateGlazeCorners(candidate)) continue;
    if (
      options?.previousCorners &&
      cornersTooSimilar(candidate, options.previousCorners)
    ) {
      continue;
    }

    corners = candidate;
    break;
  }

  corners = orientCornersLightestToDarkest(corners);

  const name = pickGlazeName(rng, options?.previousName);
  const id =
    options?.isDaily && options.localDate
      ? `daily-${options.localDate}`
      : `glaze-${seed.toString(36)}`;

  return {
    id,
    name,
    corners,
    isDaily: options?.isDaily,
    localDate: options?.localDate,
  };
}

export function getDailyGlaze(localDate: string): GlazePalette {
  const seed = hashStringToSeed(`earthen-daily-glaze-v2:${localDate}`);
  return generateProceduralGlaze({
    seed,
    isDaily: true,
    localDate,
  });
}

export function buildSolvedTiles(glaze: GlazePalette): TileItem[] {
  const orientedCorners = orientCornersLightestToDarkest(glaze.corners);
  return interpolateGrid5x5(orientedCorners).map((cell) => ({
    solvedIndex: cell.solvedIndex,
    hex: cell.hex,
    isCorner: CORNER_INDICES.has(cell.solvedIndex),
  }));
}

export function shuffleBoard(
  solvedTiles: TileItem[],
  rng: () => number = Math.random,
): TileItem[] {
  const movableIndices: number[] = [];
  for (let i = 0; i < 25; i++) {
    if (!CORNER_INDICES.has(i)) {
      movableIndices.push(i);
    }
  }

  const buildCandidate = (): { board: TileItem[]; misplaced: number } => {
    const movableTiles = movableIndices.map((idx) => solvedTiles[idx]);
    for (let i = movableTiles.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [movableTiles[i], movableTiles[j]] = [movableTiles[j], movableTiles[i]];
    }

    const board = [...solvedTiles];
    let misplaced = 0;
    movableIndices.forEach((boardIdx, k) => {
      board[boardIdx] = movableTiles[k];
      if (movableTiles[k].solvedIndex !== boardIdx) {
        misplaced++;
      }
    });
    return { board, misplaced };
  };

  for (let attempt = 0; attempt < 60; attempt++) {
    const { board, misplaced } = buildCandidate();
    if (misplaced >= 16) {
      return board;
    }
  }

  // Fallback: force cyclic shift of all 21 movable tiles (21/21 misplaced)
  const board = [...solvedTiles];
  for (let k = 0; k < movableIndices.length; k++) {
    const targetIdx = movableIndices[k];
    const sourceIdx = movableIndices[(k + 5) % movableIndices.length];
    board[targetIdx] = solvedTiles[sourceIdx];
  }
  return board;
}

export function isBoardSolved(tiles: TileItem[]): boolean {
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i].solvedIndex !== i) return false;
  }
  return true;
}

export function findGentleNudgePair(
  tiles: TileItem[],
): { fromIndex: number; targetIndex: number } | null {
  const misplaced: number[] = [];
  for (let i = 0; i < tiles.length; i++) {
    if (!CORNER_INDICES.has(i) && tiles[i].solvedIndex !== i) {
      misplaced.push(i);
    }
  }
  if (misplaced.length === 0) return null;

  const picked = misplaced[Math.floor(Math.random() * misplaced.length)];
  return {
    fromIndex: picked,
    targetIndex: tiles[picked].solvedIndex,
  };
}
