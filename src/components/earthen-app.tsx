"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { CeramicBoard } from "@/components/ceramic-board";
import { KilnDrawer } from "@/components/kiln-drawer";
import { RainyNightBg } from "@/components/rainy-night-bg";
import { earthenAudio } from "@/lib/audio";
import { lerpHex } from "@/lib/color";
import {
  formatReadableDate,
  getLocalDateKey,
  msUntilNextLocalMidnight,
} from "@/lib/date";
import {
  buildSolvedTiles,
  findGentleNudgePair,
  generateProceduralGlaze,
  getDailyGlaze,
  hashStringToSeed,
  isBoardSolved,
  mulberry32,
  shuffleBoard,
  STARTER_GLAZES,
  type GlazePalette,
  type TileItem,
} from "@/lib/glazes";
import { createHubBridge } from "@/lib/hub-bridge";
import {
  getDefaultLocalState,
  getNextMilestone,
  loadLocalState,
  recordGlazeLocally,
  saveLocalState,
  type EarthenLocalState,
} from "@/lib/storage";

interface InitialUser {
  id: string;
  email: string;
  displayName: string;
}

interface EarthenAppProps {
  initialUser?: InitialUser | null;
}

const SLEEP_WAKE_HOLD_MS = 1500;

function dealGlazeBoard(glaze: GlazePalette, deterministic = false): TileItem[] {
  const solved = buildSolvedTiles(glaze);
  if (deterministic) {
    const rng = mulberry32(hashStringToSeed(`shuffle:${glaze.id}`));
    return shuffleBoard(solved, rng);
  }
  return shuffleBoard(solved);
}

export function EarthenApp({ initialUser = null }: EarthenAppProps) {
  const [localState, setLocalState] = useState<EarthenLocalState>(getDefaultLocalState);
  const [user, setUser] = useState<InitialUser | null>(initialUser);

  const [mode, setMode] = useState<"wind-down" | "daily">("wind-down");
  const modeRef = useRef<"wind-down" | "daily">("wind-down");
  const [localDate, setLocalDate] = useState<string>(() => getLocalDateKey());

  // Initialize with Hearth & Clay deterministically for SSR hydration, then shuffle freshly on mount
  const [glaze, setGlaze] = useState<GlazePalette>(STARTER_GLAZES[0]);
  const [tiles, setTiles] = useState<TileItem[]>(() =>
    dealGlazeBoard(STARTER_GLAZES[0], true),
  );

  const [isFused, setIsFused] = useState(false);
  const [showBedtimePrompt, setShowBedtimePrompt] = useState(false);
  const [isDealing, setIsDealing] = useState(false);
  const [nudgePair, setNudgePair] = useState<{
    fromIndex: number;
    targetIndex: number;
  } | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Progressive Eye-Adaptation Dimming state
  const [elapsedActiveSeconds, setElapsedActiveSeconds] = useState(0);
  const [sessionBoards, setSessionBoards] = useState(0);
  const [sessionSwaps, setSessionSwaps] = useState(0);
  const [bonusDimness, setBonusDimness] = useState(0);

  // Sleep / OLED Black state
  const [isSleeping, setIsSleeping] = useState(false);
  const [sleepFadeIn, setSleepFadeIn] = useState(false);
  const [wakeHold, setWakeHold] = useState<{
    x: number;
    y: number;
    progress: number;
  } | null>(null);

  const streakRef = useRef(0);
  const nudgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bedtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wakeRafRef = useRef<number | null>(null);
  const wakeStartRef = useRef<number>(0);
  const wakePointRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const hubBridgeRef = useRef<ReturnType<typeof createHubBridge> | null>(null);

  // Compute monotonic dimness [0..1] reaching full night dimness over ~8-12 min or 2-3 boards
  const dimness = useMemo(() => {
    const raw =
      elapsedActiveSeconds / 600 +
      sessionBoards * 0.34 +
      sessionSwaps * 0.0025 +
      bonusDimness;
    return Math.max(0, Math.min(1, raw));
  }, [elapsedActiveSeconds, sessionBoards, sessionSwaps, bonusDimness]);

  // Couple audio gain & lowpass cutoff to dimness
  useEffect(() => {
    earthenAudio.setDimness(dimness);
  }, [dimness]);

  // Two-tier eye-adaptation CSS variables (Background & Chrome dim deeply; Tile Grid dims gently to ~54% floor)
  const themeVars = useMemo(() => {
    const chromeDim = Math.pow(dimness, 0.75);
    const tileBrightness = 1 - 0.46 * Math.pow(dimness, 1.15);
    const tileSepia = dimness * 0.08;
    return {
      "--earthen-bg": lerpHex("#14110F", "#000000", chromeDim),
      "--earthen-surface": lerpHex("#1C1714", "#060504", chromeDim),
      "--earthen-chrome-opacity": (1 - chromeDim * 0.54).toFixed(3),
      "--earthen-tile-brightness": tileBrightness.toFixed(3),
      "--earthen-tile-sepia": tileSepia.toFixed(3),
    } as CSSProperties;
  }, [dimness]);

  // Keep modeRef in sync for midnight rollover callback
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  // Hydrate local state, pick initial glaze, and fetch server profile if signed in
  useEffect(() => {
    const frameId = requestAnimationFrame(() => {
      const loaded = loadLocalState();
      setLocalState(loaded);
      earthenAudio.setSoundEnabled(loaded.soundEnabled);
      earthenAudio.setRainEnabled(loaded.rainEnabled);

      const startGlaze =
        loaded.starterIndex < STARTER_GLAZES.length
          ? STARTER_GLAZES[loaded.starterIndex]
          : generateProceduralGlaze();
      setGlaze(startGlaze);
      setTiles(dealGlazeBoard(startGlaze));
    });

    const bridge = createHubBridge();
    hubBridgeRef.current = bridge;

    // Fetch authenticated profile (also works in hub via Bearer token)
    void fetch("/api/profile", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || !data.authenticated || !data.user) return;
        setUser({
          id: String(data.user.id),
          email: String(data.user.email ?? ""),
          displayName: String(data.user.displayName ?? "Night Potter"),
        });
        if (Array.isArray(data.glazes) && data.glazes.length > 0) {
          setLocalState((prev) => {
            const seen = new Set(prev.completedGlazes.map((g) => g.id));
            const merged = [...prev.completedGlazes];
            for (const g of data.glazes) {
              if (!seen.has(g.id)) {
                merged.push(g);
                seen.add(g.id);
              }
            }
            const next = {
              ...prev,
              totalBoardsFired: Math.max(
                prev.totalBoardsFired,
                Number(data.totalBoards ?? 0),
              ),
              completedGlazes: merged.slice(0, 60),
            };
            saveLocalState(next);
            return next;
          });
        }
      })
      .catch(() => {});

    return () => {
      cancelAnimationFrame(frameId);
      bridge.destroy();
      hubBridgeRef.current = null;
    };
  }, []);

  // Continuous elapsed play time ticker for smooth eye-adaptation dimming
  useEffect(() => {
    if (isSleeping) return;
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      setElapsedActiveSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [isSleeping]);

  // Local-midnight rollover detection (timer + focus + visibilitychange)
  useEffect(() => {
    const checkRollover = () => {
      const current = getLocalDateKey();
      setLocalDate((prev) => {
        if (prev === current) return prev;
        if (modeRef.current === "daily") {
          const todaysGlaze = getDailyGlaze(current);
          setGlaze(todaysGlaze);
          setTiles(dealGlazeBoard(todaysGlaze, true));
          setIsFused(false);
          setShowBedtimePrompt(false);
          setNudgePair(null);
        }
        return current;
      });
    };

    const timer = setTimeout(checkRollover, msUntilNextLocalMidnight());
    window.addEventListener("focus", checkRollover);
    document.addEventListener("visibilitychange", checkRollover);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", checkRollover);
      document.removeEventListener("visibilitychange", checkRollover);
    };
  }, [localDate]);

  const submitCompletionToServer = useCallback(
    (
      completedGlaze: GlazePalette,
      completedMode: "wind-down" | "daily",
      dateKey: string,
      stateSnapshot: EarthenLocalState,
    ) => {
      void fetch("/api/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          glazeId: completedGlaze.id,
          glazeName: completedGlaze.name,
          corners: completedGlaze.corners,
          mode: completedMode,
          localDate: dateKey,
          guestId: stateSnapshot.guestId,
          displayName: stateSnapshot.guestDisplayName || undefined,
        }),
      }).catch(() => {});

      void hubBridgeRef.current?.reportProgress({
        date: dateKey,
        status: "solved",
        summaryNote: `${completedGlaze.name} glazed`,
        metrics: {
          score: stateSnapshot.totalBoardsFired,
        },
        updatedAt: new Date().toISOString(),
      });
    },
    [],
  );

  const handleBoardSolved = useCallback(
    (completedGlaze: GlazePalette) => {
      setIsFused(true);
      setNudgePair(null);
      setSessionBoards((b) => b + 1);
      earthenAudio.playCompletionChord();

      const todayKey = getLocalDateKey();
      setLocalState((prev) => {
        const next = recordGlazeLocally(prev, completedGlaze, mode, todayKey);
        submitCompletionToServer(completedGlaze, mode, todayKey, next);
        return next;
      });

      if (bedtimeTimerRef.current) clearTimeout(bedtimeTimerRef.current);
      bedtimeTimerRef.current = setTimeout(() => {
        setShowBedtimePrompt(true);
      }, 1700);
    },
    [mode, submitCompletionToServer],
  );

  const handleSwap = useCallback(
    (indexA: number, indexB: number) => {
      if (isFused) return;
      setNudgePair(null);

      const next = [...tiles];
      [next[indexA], next[indexB]] = [next[indexB], next[indexA]];

      const placedCorrectly =
        next[indexA].solvedIndex === indexA ||
        next[indexB].solvedIndex === indexB;

      if (placedCorrectly) {
        streakRef.current = Math.min(7, streakRef.current + 1);
      } else {
        streakRef.current = 0;
      }

      // Trigger stone placement audio synchronously inside the pointer gesture
      earthenAudio.playSwap(placedCorrectly, streakRef.current);
      setTiles(next);
      setSessionSwaps((s) => s + 1);

      if (isBoardSolved(next)) {
        setTimeout(() => handleBoardSolved(glaze), 120);
      }
    },
    [isFused, tiles, glaze, handleBoardSolved],
  );

  const handleTapFused = useCallback(() => {
    if (isFused && !showBedtimePrompt) {
      if (bedtimeTimerRef.current) clearTimeout(bedtimeTimerRef.current);
      setShowBedtimePrompt(true);
    }
  }, [isFused, showBedtimePrompt]);

  const handleToggleSound = () => {
    earthenAudio.unlock();
    setLocalState((prev) => {
      const nextEnabled = !prev.soundEnabled;
      earthenAudio.setSoundEnabled(nextEnabled);
      const next = { ...prev, soundEnabled: nextEnabled };
      saveLocalState(next);
      return next;
    });
  };

  const handleToggleRain = () => {
    earthenAudio.unlock();
    setLocalState((prev) => {
      const nextRain = !prev.rainEnabled;
      const nextSound = nextRain ? true : prev.soundEnabled;
      earthenAudio.setSoundEnabled(nextSound);
      earthenAudio.setRainEnabled(nextRain);
      const next = { ...prev, rainEnabled: nextRain, soundEnabled: nextSound };
      saveLocalState(next);
      return next;
    });
  };

  const handleGentleNudge = () => {
    if (isFused) return;
    earthenAudio.unlock();
    const pair = findGentleNudgePair(tiles);
    if (!pair) return;
    earthenAudio.playNudge();
    setNudgePair(pair);
    if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);
    nudgeTimerRef.current = setTimeout(() => {
      setNudgePair(null);
    }, 2200);
  };

  const dealSpecificGlaze = useCallback((pickedGlaze: GlazePalette) => {
    setIsDealing(true);
    setShowBedtimePrompt(false);
    setNudgePair(null);
    streakRef.current = 0;

    setTimeout(() => {
      setMode("wind-down");
      setGlaze(pickedGlaze);
      setTiles(dealGlazeBoard(pickedGlaze, false));
      setIsFused(false);
      setIsDealing(false);
    }, 220);
  }, []);

  const dealNextBoard = useCallback(
    (nextMode: "wind-down" | "daily", deepenDimness: boolean) => {
      setIsDealing(true);
      setShowBedtimePrompt(false);
      setNudgePair(null);
      streakRef.current = 0;

      if (deepenDimness) {
        setBonusDimness((d) => Math.min(1, d + 0.08));
      }

      setTimeout(() => {
        let nextGlaze: GlazePalette;
        if (nextMode === "daily") {
          nextGlaze = getDailyGlaze(getLocalDateKey());
        } else {
          // Serve next starter glaze if not yet played, otherwise infinite procedural
          const starterIdx = STARTER_GLAZES.findIndex(
            (s) =>
              s.id !== glaze.id &&
              !localState.completedGlazes.some((c) => c.id === s.id),
          );
          if (starterIdx !== -1 && localState.starterIndex < STARTER_GLAZES.length) {
            nextGlaze = STARTER_GLAZES[starterIdx];
          } else {
            nextGlaze = generateProceduralGlaze({
              previousName: glaze.name,
              previousCorners: glaze.corners,
            });
          }
        }

        setMode(nextMode);
        setGlaze(nextGlaze);
        setTiles(dealGlazeBoard(nextGlaze, nextMode === "daily"));
        setIsFused(false);
        setIsDealing(false);
      }, 240);
    },
    [glaze, localState.completedGlazes, localState.starterIndex],
  );

  const handleGoodnight = () => {
    earthenAudio.playLampClickAndFadeOut(2.5);
    setIsSleeping(true);
    requestAnimationFrame(() => {
      setSleepFadeIn(true);
    });
  };

  const cancelWakeHold = useCallback(() => {
    if (wakeRafRef.current !== null) {
      cancelAnimationFrame(wakeRafRef.current);
      wakeRafRef.current = null;
    }
    setWakeHold(null);
  }, []);

  const wakeIntoNewSession = useCallback(() => {
    cancelWakeHold();
    earthenAudio.wakeFromSleep();
    // Reset dimness smoothly back to starting dusk level
    setElapsedActiveSeconds(0);
    setSessionBoards(0);
    setSessionSwaps(0);
    setBonusDimness(0);
    setSleepFadeIn(false);

    const freshGlaze = generateProceduralGlaze({
      previousName: glaze.name,
      previousCorners: glaze.corners,
    });
    setMode("wind-down");
    setGlaze(freshGlaze);
    setTiles(dealGlazeBoard(freshGlaze));
    setIsFused(false);
    setShowBedtimePrompt(false);

    setTimeout(() => {
      setIsSleeping(false);
    }, 1000);
  }, [cancelWakeHold, glaze]);

  const handleSleepPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    wakeStartRef.current = performance.now();
    wakePointRef.current = { x: e.clientX, y: e.clientY };

    const tick = (now: number) => {
      const elapsed = now - wakeStartRef.current;
      const progress = Math.min(1, elapsed / SLEEP_WAKE_HOLD_MS);
      if (elapsed > 180) {
        setWakeHold({
          x: wakePointRef.current.x,
          y: wakePointRef.current.y,
          progress,
        });
      }
      if (progress >= 1) {
        wakeIntoNewSession();
        return;
      }
      wakeRafRef.current = requestAnimationFrame(tick);
    };

    wakeRafRef.current = requestAnimationFrame(tick);
  };

  const handleUpdateGuestName = async (name: string) => {
    setLocalState((prev) => {
      const next = { ...prev, guestDisplayName: name };
      saveLocalState(next);
      return next;
    });
    await fetch("/api/leaderboard", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        guestId: localState.guestId,
        displayName: name,
        localBoards: localState.totalBoardsFired,
        localDate: getLocalDateKey(),
      }),
    });
  };

  const handleUpdateUserName = async (name: string) => {
    const res = await fetch("/api/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: name }),
    });
    if (!res.ok) throw new Error("Failed to save");
    setUser((prev) => (prev ? { ...prev, displayName: name } : prev));
  };

  const milestone = getNextMilestone(localState.totalBoardsFired);
  const dailyCompletedToday = localState.dailyCompletedDates.includes(localDate);

  return (
    <main
      className="relative flex min-h-[100dvh] w-full flex-col items-center justify-between overflow-hidden px-4 pb-6 pt-6 sm:pb-8 sm:pt-8"
      style={{
        ...themeVars,
        backgroundColor: "var(--earthen-bg, #14110F)",
        color: "#D9CBB8",
        transition: "background-color 1100ms ease",
      }}
    >
      {/* Rainy Night Window Atmosphere */}
      <RainyNightBg
        dimness={dimness}
        rainActive={localState.rainEnabled}
        isSleeping={isSleeping}
      />

      {/* Quiet Top Header */}
      <header
        className="relative z-10 flex w-full max-w-[416px] flex-col items-center text-center transition-opacity duration-1000"
        style={{ opacity: "var(--earthen-chrome-opacity, 1)" }}
      >
        <h1 className="font-serif text-[28px] font-normal tracking-[0.06em] text-[#D9CBB8]">
          Earthen
        </h1>
        <p className="mt-0.5 flex items-center gap-2 font-serif text-base italic tracking-wide text-[#8E7F70]">
          <span>{glaze.name}</span>
          {mode === "daily" && (
            <span className="rounded-full border border-[#C88A52]/30 px-2 py-0.5 font-sans text-[10px] not-italic uppercase tracking-[0.12em] text-[#C88A52]/85">
              Tonight · {formatReadableDate(localDate)}
            </span>
          )}
        </p>
      </header>

      {/* Center 5x5 Ceramic Glaze Puzzle */}
      <section className="relative z-10 my-auto flex w-full max-w-[416px] flex-col items-center py-3">
        <CeramicBoard
          tiles={tiles}
          isFused={isFused}
          isDealing={isDealing}
          nudgePair={nudgePair}
          onSwap={handleSwap}
          onTapFused={handleTapFused}
        />
      </section>

      {/* Lower Thumb Zone: Minimal Zero-Pressure Controls OR Bedtime Check-In */}
      <footer
        className="relative z-10 flex min-h-[126px] w-full max-w-[416px] flex-col items-center justify-end transition-opacity duration-1000"
        style={{ opacity: "var(--earthen-chrome-opacity, 1)" }}
      >
        {showBedtimePrompt ? (
          <div className="w-full space-y-3 text-center animate-earthen-fade">
            <div>
              <p className="font-serif text-[23px] font-normal tracking-wide text-[#D9CBB8]">
                Are you ready for bed?
              </p>
              <p className="mt-0.5 text-[11px] tracking-wide text-[#8E7F70]">
                {milestone.summary}
              </p>
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={handleGoodnight}
                className="min-h-[48px] flex-1 rounded-xl border border-[#C88A52]/45 bg-[#C88A52]/16 px-4 text-sm font-medium tracking-wide text-[#D9CBB8] transition hover:bg-[#C88A52]/24 active:scale-[0.98]"
              >
                Yes, goodnight
              </button>
              <button
                type="button"
                onClick={() => dealNextBoard("wind-down", true)}
                className="min-h-[48px] flex-1 rounded-xl border border-[#D9CBB8]/12 bg-[#1C1714]/70 px-4 text-sm tracking-wide text-[#D9CBB8]/85 transition hover:border-[#D9CBB8]/25 hover:text-[#D9CBB8] active:scale-[0.98]"
              >
                Not yet, another board
              </button>
            </div>
          </div>
        ) : (
          <nav
            aria-label="Puzzle controls"
            className="flex w-full items-center justify-around rounded-2xl border border-[#D9CBB8]/6 px-2 py-1.5"
            style={{ backgroundColor: "var(--earthen-surface, #1C1714)" }}
          >
            {/* Night Rain Toggle */}
            <button
              type="button"
              onClick={handleToggleRain}
              aria-pressed={localState.rainEnabled}
              className={`flex min-h-[48px] min-w-[64px] flex-col items-center justify-center gap-1 rounded-xl px-3 transition active:scale-[0.96] ${
                localState.rainEnabled
                  ? "text-[#C88A52]"
                  : "text-[#8E7F70] hover:text-[#D9CBB8]"
              }`}
            >
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 3.5C12 3.5 6.5 10.2 6.5 14a5.5 5.5 0 0 0 11 0C17.5 10.2 12 3.5 12 3.5z" />
              </svg>
              <span className="text-[10px] tracking-[0.08em]">Rain</span>
            </button>

            {/* Sound Toggle */}
            <button
              type="button"
              onClick={handleToggleSound}
              aria-pressed={localState.soundEnabled}
              className={`flex min-h-[48px] min-w-[64px] flex-col items-center justify-center gap-1 rounded-xl px-3 transition active:scale-[0.96] ${
                localState.soundEnabled
                  ? "text-[#D9CBB8]"
                  : "text-[#8E7F70]/65 hover:text-[#D9CBB8]"
              }`}
            >
              {localState.soundEnabled ? (
                <svg
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M11 5L6 9H3v6h3l5 4V5z" />
                  <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                </svg>
              ) : (
                <svg
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M11 5L6 9H3v6h3l5 4V5z" />
                  <path d="M16 9l5 6M21 9l-5 6" />
                </svg>
              )}
              <span className="text-[10px] tracking-[0.08em]">
                {localState.soundEnabled ? "Sound" : "Muted"}
              </span>
            </button>

            {/* Gentle Nudge (Lantern) */}
            <button
              type="button"
              onClick={handleGentleNudge}
              disabled={isFused}
              className="flex min-h-[48px] min-w-[64px] flex-col items-center justify-center gap-1 rounded-xl px-3 text-[#8E7F70] transition hover:text-[#C88A52] active:scale-[0.96] disabled:opacity-35"
            >
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 4h6" />
                <path d="M12 2v2" />
                <rect x="7" y="6" width="10" height="12" rx="3" />
                <path d="M12 10v4" />
                <path d="M8 20h8" />
              </svg>
              <span className="text-[10px] tracking-[0.08em]">Nudge</span>
            </button>

            {/* Kiln Shelf & Ledger Drawer */}
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="flex min-h-[48px] min-w-[64px] flex-col items-center justify-center gap-1 rounded-xl px-3 text-[#8E7F70] transition hover:text-[#D9CBB8] active:scale-[0.96]"
            >
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
                <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
                <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
                <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
              </svg>
              <span className="text-[10px] tracking-[0.08em]">Shelf</span>
            </button>
          </nav>
        )}
      </footer>

      {/* Kiln Shelf & Quiet Ledger Drawer */}
      <KilnDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        mode={mode}
        currentGlazeId={glaze.id}
        localDate={localDate}
        dailyCompletedToday={dailyCompletedToday}
        totalBoardsFired={localState.totalBoardsFired}
        completedGlazes={localState.completedGlazes}
        user={user}
        guestId={localState.guestId}
        guestDisplayName={localState.guestDisplayName}
        onSelectMode={(nextMode) => dealNextBoard(nextMode, false)}
        onSelectGlaze={(picked) => dealSpecificGlaze(picked)}
        onUpdateGuestName={handleUpdateGuestName}
        onUpdateUserName={handleUpdateUserName}
      />

      {/* Pure OLED Black Sleep Overlay with 1.5s Press-and-Hold Wake */}
      {isSleeping && (
        <div
          role="button"
          tabIndex={0}
          aria-label="Goodnight black screen. Press and hold for 1.5 seconds to wake a new session."
          onPointerDown={handleSleepPointerDown}
          onPointerUp={cancelWakeHold}
          onPointerCancel={cancelWakeHold}
          onPointerLeave={cancelWakeHold}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              wakeIntoNewSession();
            }
          }}
          className="fixed inset-0 z-50 select-none bg-black"
          style={{
            touchAction: "none",
            opacity: sleepFadeIn ? 1 : 0,
            transition: sleepFadeIn
              ? "opacity 2400ms cubic-bezier(0.22, 1, 0.36, 1)"
              : "opacity 1000ms ease",
          }}
        >
          {/* Whisper-faint warm hold progress ring shown ONLY while actively holding */}
          {wakeHold && (
            <svg
              width="64"
              height="64"
              viewBox="0 0 64 64"
              className="pointer-events-none fixed"
              style={{
                left: `${wakeHold.x - 32}px`,
                top: `${wakeHold.y - 32}px`,
              }}
            >
              <circle
                cx="32"
                cy="32"
                r="24"
                fill="none"
                stroke="rgba(200, 138, 82, 0.14)"
                strokeWidth="2"
              />
              <circle
                cx="32"
                cy="32"
                r="24"
                fill="none"
                stroke="rgba(200, 138, 82, 0.42)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 24}
                strokeDashoffset={2 * Math.PI * 24 * (1 - wakeHold.progress)}
                transform="rotate(-90 32 32)"
              />
            </svg>
          )}
        </div>
      )}
    </main>
  );
}
