import type { GlazePalette } from "./glazes";

export interface SavedGlazeRecord {
  id: string;
  name: string;
  corners: [string, string, string, string];
  mode: "wind-down" | "daily";
  localDate: string;
  completedAt: string;
}

export interface EarthenLocalState {
  soundEnabled: boolean;
  rainEnabled: boolean;
  starterIndex: number;
  totalBoardsFired: number;
  completedGlazes: SavedGlazeRecord[];
  dailyCompletedDates: string[];
  guestId: string;
  guestDisplayName: string;
}

const STORAGE_KEY = "earthen_state_v1";

function generateGuestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 24);
  }
  return `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export function getDefaultLocalState(): EarthenLocalState {
  return {
    soundEnabled: true,
    rainEnabled: false,
    starterIndex: 0,
    totalBoardsFired: 0,
    completedGlazes: [],
    dailyCompletedDates: [],
    guestId: generateGuestId(),
    guestDisplayName: "",
  };
}

export function loadLocalState(): EarthenLocalState {
  if (typeof window === "undefined") return getDefaultLocalState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = getDefaultLocalState();
      saveLocalState(initial);
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<EarthenLocalState>;
    const guestId =
      typeof parsed.guestId === "string" && parsed.guestId.length >= 8
        ? parsed.guestId
        : generateGuestId();

    return {
      soundEnabled:
        typeof parsed.soundEnabled === "boolean" ? parsed.soundEnabled : true,
      rainEnabled:
        typeof parsed.rainEnabled === "boolean" ? parsed.rainEnabled : false,
      starterIndex:
        typeof parsed.starterIndex === "number" && parsed.starterIndex >= 0
          ? Math.floor(parsed.starterIndex)
          : 0,
      totalBoardsFired:
        typeof parsed.totalBoardsFired === "number" && parsed.totalBoardsFired >= 0
          ? Math.floor(parsed.totalBoardsFired)
          : 0,
      completedGlazes: Array.isArray(parsed.completedGlazes)
        ? parsed.completedGlazes.slice(0, 60)
        : [],
      dailyCompletedDates: Array.isArray(parsed.dailyCompletedDates)
        ? parsed.dailyCompletedDates.slice(0, 90)
        : [],
      guestId,
      guestDisplayName:
        typeof parsed.guestDisplayName === "string" ? parsed.guestDisplayName : "",
    };
  } catch {
    return getDefaultLocalState();
  }
}

export function saveLocalState(state: EarthenLocalState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function recordGlazeLocally(
  prev: EarthenLocalState,
  glaze: GlazePalette,
  mode: "wind-down" | "daily",
  localDate: string,
): EarthenLocalState {
  const alreadyCompletedToday =
    mode === "daily" && prev.dailyCompletedDates.includes(localDate);

  const nextRecord: SavedGlazeRecord = {
    id: glaze.id,
    name: glaze.name,
    corners: glaze.corners,
    mode,
    localDate,
    completedAt: new Date().toISOString(),
  };

  const filtered = prev.completedGlazes.filter((g) => g.id !== glaze.id);
  const nextGlazes = [nextRecord, ...filtered].slice(0, 60);

  const nextDailyDates =
    mode === "daily" && !alreadyCompletedToday
      ? [localDate, ...prev.dailyCompletedDates].slice(0, 90)
      : prev.dailyCompletedDates;

  const nextStarterIndex = glaze.isStarter
    ? Math.max(prev.starterIndex, prev.starterIndex + 1)
    : prev.starterIndex;

  const next: EarthenLocalState = {
    ...prev,
    starterIndex: nextStarterIndex,
    totalBoardsFired: alreadyCompletedToday
      ? prev.totalBoardsFired
      : prev.totalBoardsFired + 1,
    completedGlazes: nextGlazes,
    dailyCompletedDates: nextDailyDates,
  };

  saveLocalState(next);
  return next;
}

export interface KilnMilestone {
  label: string;
  current: number;
  target: number;
  percent: number;
  summary: string;
}

const MILESTONE_TIERS = [
  { target: 3, label: "Starter Glazes" },
  { target: 7, label: "Kiln Apprentice" },
  { target: 15, label: "Hearth Keeper" },
  { target: 30, label: "Night Potter" },
  { target: 50, label: "Master of Stoneware" },
  { target: 100, label: "Quiet Kiln Elder" },
];

export function getNextMilestone(totalBoards: number): KilnMilestone {
  for (const tier of MILESTONE_TIERS) {
    if (totalBoards < tier.target) {
      const percent = Math.round((totalBoards / tier.target) * 100);
      return {
        label: tier.label,
        current: totalBoards,
        target: tier.target,
        percent,
        summary: `${tier.label} · ${totalBoards} of ${tier.target} glazes fired`,
      };
    }
  }
  const nextTarget = Math.ceil((totalBoards + 1) / 50) * 50;
  return {
    label: "Endless Kiln",
    current: totalBoards,
    target: nextTarget,
    percent: Math.round((totalBoards / nextTarget) * 100),
    summary: `${totalBoards} ceramic glazes fired`,
  };
}
