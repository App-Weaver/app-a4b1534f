"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";
import { formatReadableDate } from "@/lib/date";
import {
  generateProceduralGlaze,
  getDailyGlaze,
  STARTER_GLAZES,
  type GlazePalette,
} from "@/lib/glazes";
import { getNextMilestone, type SavedGlazeRecord } from "@/lib/storage";

interface UserInfo {
  id: string;
  email: string;
  displayName: string;
}

interface TonightEntry {
  playerKey: string;
  displayName: string;
  glazeName: string;
  completedAt: string;
  totalBoards: number;
}

interface AllTimeEntry {
  playerKey: string;
  displayName: string;
  totalBoards: number;
  dailyBoards: number;
  lastLocalDate: string | null;
}

interface KilnDrawerProps {
  open: boolean;
  onClose: () => void;
  mode: "wind-down" | "daily";
  currentGlazeId: string;
  localDate: string;
  dailyCompletedToday: boolean;
  totalBoardsFired: number;
  completedGlazes: SavedGlazeRecord[];
  user: UserInfo | null;
  guestId: string;
  guestDisplayName: string;
  onSelectMode: (mode: "wind-down" | "daily") => void;
  onSelectGlaze: (glaze: GlazePalette) => void;
  onUpdateGuestName: (name: string) => Promise<void>;
  onUpdateUserName: (name: string) => Promise<void>;
}

export function KilnDrawer({
  open,
  onClose,
  mode,
  currentGlazeId,
  localDate,
  dailyCompletedToday,
  totalBoardsFired,
  completedGlazes,
  user,
  guestId,
  guestDisplayName,
  onSelectMode,
  onSelectGlaze,
  onUpdateGuestName,
  onUpdateUserName,
}: KilnDrawerProps) {
  const [tab, setTab] = useState<"shelf" | "ledger">("shelf");
  const [ledgerScope, setLedgerScope] = useState<"tonight" | "all-time">("tonight");
  const [tonight, setTonight] = useState<TonightEntry[]>([]);
  const [allTime, setAllTime] = useState<AllTimeEntry[]>([]);
  const [dbConfigured, setDbConfigured] = useState<boolean>(true);
  const [loadingLedger, setLoadingLedger] = useState(false);

  const [draftName, setDraftName] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [nameMessage, setNameMessage] = useState<string | null>(null);

  const nameInput = draftName ?? (user ? user.displayName : guestDisplayName);

  const fetchLeaderboard = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/leaderboard?date=${encodeURIComponent(localDate)}`,
        { cache: "no-store" },
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        dbConfigured?: boolean;
        tonight?: TonightEntry[];
        allTime?: AllTimeEntry[];
      };
      setDbConfigured(data.dbConfigured !== false);
      setTonight(Array.isArray(data.tonight) ? data.tonight : []);
      setAllTime(Array.isArray(data.allTime) ? data.allTime : []);
    } catch {
      // Quietly ignore offline errors
    } finally {
      setLoadingLedger(false);
    }
  }, [localDate]);

  useEffect(() => {
    if (!open || tab !== "ledger") return;
    let active = true;
    void fetch(`/api/leaderboard?date=${encodeURIComponent(localDate)}`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            dbConfigured?: boolean;
            tonight?: TonightEntry[];
            allTime?: AllTimeEntry[];
          } | null,
        ) => {
          if (!active || !data) return;
          setDbConfigured(data.dbConfigured !== false);
          setTonight(Array.isArray(data.tonight) ? data.tonight : []);
          setAllTime(Array.isArray(data.allTime) ? data.allTime : []);
        },
      )
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingLedger(false);
      });
    return () => {
      active = false;
    };
  }, [open, tab, localDate]);

  if (!open) return null;

  const dailyGlaze = getDailyGlaze(localDate);
  const milestone = getNextMilestone(totalBoardsFired);
  const currentPlayerKey = user ? `user:${user.id}` : `guest:${guestId}`;

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed || trimmed.length > 24) {
      setNameMessage("Use 1 to 24 characters.");
      return;
    }
    setSavingName(true);
    setNameMessage(null);
    try {
      if (user) {
        await onUpdateUserName(trimmed);
      } else {
        await onUpdateGuestName(trimmed);
      }
      setDraftName(null);
      setNameMessage("Saved.");
      await fetchLeaderboard();
    } catch {
      setNameMessage("Could not save right now.");
    } finally {
      setSavingName(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 backdrop-blur-[2px] animate-earthen-fade"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Kiln Shelf and Quiet Ledger"
    >
      <div
        className="w-full max-w-md rounded-t-[20px] border-t border-[#D9CBB8]/10 px-5 pb-7 pt-4 text-[#D9CBB8] shadow-2xl animate-earthen-sheet"
        style={{ backgroundColor: "var(--earthen-surface, #1C1714)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pull indicator & header */}
        <div className="mb-3 flex items-center justify-between">
          <div className="flex gap-1 rounded-full bg-[#14110F]/80 p-1">
            <button
              type="button"
              onClick={() => setTab("shelf")}
              className={`min-h-[36px] rounded-full px-4 text-xs tracking-wide transition ${
                tab === "shelf"
                  ? "bg-[#C88A52]/20 text-[#D9CBB8]"
                  : "text-[#8E7F70] hover:text-[#D9CBB8]"
              }`}
            >
              Kiln Shelf
            </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoadingLedger(true);
                    setTab("ledger");
                  }}
                  className={`min-h-[36px] rounded-full px-4 text-xs tracking-wide transition ${
                    tab === "ledger"
                      ? "bg-[#C88A52]/20 text-[#D9CBB8]"
                      : "text-[#8E7F70] hover:text-[#D9CBB8]"
                  }`}
                >
                  Quiet Ledger
                </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close shelf"
            className="flex h-11 w-11 items-center justify-center rounded-full text-[#8E7F70] transition hover:bg-[#D9CBB8]/5 hover:text-[#D9CBB8]"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {tab === "shelf" ? (
          <div className="max-h-[68dvh] space-y-5 overflow-y-auto pr-1">
            {/* Mode switcher: Wind-Down vs Tonight's Glaze */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onSelectMode("wind-down");
                  onClose();
                }}
                className={`flex min-h-[68px] flex-col items-start justify-center rounded-xl border p-3 text-left transition ${
                  mode === "wind-down"
                    ? "border-[#C88A52]/60 bg-[#C88A52]/10"
                    : "border-[#D9CBB8]/10 bg-[#14110F]/50 hover:border-[#D9CBB8]/20"
                }`}
              >
                <span className="font-serif text-base text-[#D9CBB8]">Wind-Down</span>
                <span className="mt-0.5 text-[11px] text-[#8E7F70]">
                  Endless calm glazes
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onSelectMode("daily");
                  onClose();
                }}
                className={`flex min-h-[68px] flex-col items-start justify-center rounded-xl border p-3 text-left transition ${
                  mode === "daily"
                    ? "border-[#C88A52]/60 bg-[#C88A52]/10"
                    : "border-[#D9CBB8]/10 bg-[#14110F]/50 hover:border-[#D9CBB8]/20"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="font-serif text-base text-[#D9CBB8]">
                    Tonight&apos;s Glaze
                  </span>
                  {dailyCompletedToday && (
                    <span className="h-2 w-2 rounded-full bg-[#C88A52]" title="Completed tonight" />
                  )}
                </div>
                <span className="mt-0.5 text-[11px] text-[#8E7F70]">
                  {formatReadableDate(localDate)} · {dailyGlaze.name}
                </span>
              </button>
            </div>

            {/* Meta Loop Milestone */}
            <div className="rounded-xl border border-[#D9CBB8]/8 bg-[#14110F]/55 p-3.5">
              <div className="flex items-baseline justify-between">
                <span className="font-serif text-base text-[#D9CBB8]">
                  {milestone.label}
                </span>
                <span className="text-xs text-[#8E7F70]">
                  {milestone.current} / {milestone.target}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#D9CBB8]/10">
                <div
                  className="h-full rounded-full bg-[#C88A52]/75 transition-all duration-700"
                  style={{ width: `${Math.min(100, milestone.percent)}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] text-[#8E7F70]">
                {totalBoardsFired === 0
                  ? "Finish your first board to place a glaze on your shelf."
                  : `${totalBoardsFired} calm glaze${totalBoardsFired === 1 ? "" : "s"} fired across your evenings.`}
              </p>
            </div>

            {/* Curated Glaze Palettes */}
            <div>
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs uppercase tracking-[0.14em] text-[#8E7F70]">
                  Glaze Studio
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    onSelectGlaze(generateProceduralGlaze());
                    onClose();
                  }}
                  className="text-xs text-[#C88A52] transition hover:underline"
                >
                  Mix fresh glaze
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {STARTER_GLAZES.map((palette) => {
                  const isActive = palette.id === currentGlazeId;
                  const isFired = completedGlazes.some((g) => g.id === palette.id);
                  return (
                    <button
                      key={palette.id}
                      type="button"
                      onClick={() => {
                        onSelectGlaze(palette);
                        onClose();
                      }}
                      className={`group flex items-center gap-2.5 rounded-xl border p-2 text-left transition active:scale-[0.98] ${
                        isActive
                          ? "border-[#C88A52]/55 bg-[#C88A52]/10"
                          : "border-[#D9CBB8]/8 bg-[#14110F]/50 hover:border-[#D9CBB8]/20"
                      }`}
                    >
                      <span
                        className="h-8 w-8 shrink-0 rounded-md"
                        style={{
                          background: `linear-gradient(135deg, ${palette.corners[0]} 0%, ${palette.corners[1]} 48%, ${palette.corners[3]} 100%)`,
                          filter: "brightness(var(--earthen-tile-brightness, 1))",
                        }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-serif text-sm text-[#D9CBB8]">
                          {palette.name}
                        </span>
                        {isFired && (
                          <span className="block text-[10px] text-[#8E7F70]">
                            Fired
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Fired Glaze Collection */}
            <div>
              <h3 className="mb-2.5 text-xs uppercase tracking-[0.14em] text-[#8E7F70]">
                Fired Glazes
              </h3>
              {completedGlazes.length === 0 ? (
                <p className="rounded-xl border border-[#D9CBB8]/6 bg-[#14110F]/40 px-4 py-6 text-center text-xs text-[#8E7F70]">
                  Your kiln shelf is quiet. Completed glazes rest here.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2.5">
                  {completedGlazes.slice(0, 12).map((glaze) => (
                    <div
                      key={`${glaze.id}-${glaze.completedAt}`}
                      className="overflow-hidden rounded-lg border border-[#D9CBB8]/8 bg-[#14110F]/50"
                    >
                      <div
                        className="h-12 w-full"
                        style={{
                          background: `linear-gradient(135deg, ${glaze.corners[0]} 0%, ${glaze.corners[1]} 45%, ${glaze.corners[3]} 100%)`,
                          filter: "brightness(var(--earthen-tile-brightness, 1))",
                        }}
                      />
                      <div className="px-2 py-1.5">
                        <p className="truncate font-serif text-xs text-[#D9CBB8]">
                          {glaze.name}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="max-h-[68dvh] space-y-4 overflow-y-auto pr-1">
            {/* Display name & account controls */}
            <div className="rounded-xl border border-[#D9CBB8]/8 bg-[#14110F]/55 p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs text-[#8E7F70]">
                  {user ? `Signed in · ${user.email}` : "Playing as guest"}
                </span>
                {user ? (
                  <SignOutButton className="text-xs text-[#8E7F70] underline-offset-4 transition hover:text-[#D9CBB8] hover:underline" />
                ) : (
                  <Link
                    href="/auth"
                    className="text-xs text-[#C88A52] underline-offset-4 transition hover:underline"
                  >
                    Sign in
                  </Link>
                )}
              </div>

              <form onSubmit={(e) => void handleSaveName(e)} className="flex gap-2">
                <input
                  type="text"
                  maxLength={24}
                  value={nameInput}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="Your ledger name"
                  aria-label="Display name"
                  className="min-h-[44px] flex-1 rounded-lg border border-[#D9CBB8]/15 bg-[#1C1714] px-3 text-sm text-[#D9CBB8] placeholder-[#8E7F70]/60 focus:border-[#C88A52]/60 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingName}
                  className="min-h-[44px] rounded-lg border border-[#C88A52]/40 bg-[#C88A52]/15 px-4 text-xs font-medium text-[#D9CBB8] transition hover:bg-[#C88A52]/25 active:scale-[0.98] disabled:opacity-50"
                >
                  {savingName ? "Saving…" : "Save"}
                </button>
              </form>
              {nameMessage && (
                <p className="mt-1.5 text-[11px] text-[#8E7F70]">{nameMessage}</p>
              )}
            </div>

            {/* Scope toggle */}
            <div className="flex items-center justify-between">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setLedgerScope("tonight")}
                  className={`min-h-[36px] rounded-lg px-3 text-xs transition ${
                    ledgerScope === "tonight"
                      ? "bg-[#D9CBB8]/12 text-[#D9CBB8]"
                      : "text-[#8E7F70] hover:text-[#D9CBB8]"
                  }`}
                >
                  Tonight ({formatReadableDate(localDate)})
                </button>
                <button
                  type="button"
                  onClick={() => setLedgerScope("all-time")}
                  className={`min-h-[36px] rounded-lg px-3 text-xs transition ${
                    ledgerScope === "all-time"
                      ? "bg-[#D9CBB8]/12 text-[#D9CBB8]"
                      : "text-[#8E7F70] hover:text-[#D9CBB8]"
                  }`}
                >
                  All-Time Glazes
                </button>
              </div>
            </div>

            {!dbConfigured ? (
              <p className="rounded-xl border border-[#D9CBB8]/8 bg-[#14110F]/40 p-4 text-xs text-[#8E7F70]">
                The shared Quiet Ledger activates automatically once DATABASE_URL is connected. Your local Kiln Shelf remains saved on this device.
              </p>
            ) : loadingLedger ? (
              <p className="py-6 text-center text-xs text-[#8E7F70]">
                Loading quiet ledger…
              </p>
            ) : ledgerScope === "tonight" ? (
              tonight.length === 0 ? (
                <p className="rounded-xl border border-[#D9CBB8]/8 bg-[#14110F]/40 px-4 py-6 text-center text-xs text-[#8E7F70]">
                  No one has fired Tonight&apos;s Glaze yet. Save a name above and finish tonight&apos;s board to sign the ledger.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {tonight.map((entry, idx) => {
                    const isMe = entry.playerKey === currentPlayerKey;
                    return (
                      <li
                        key={`${entry.playerKey}-${idx}`}
                        className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-sm ${
                          isMe
                            ? "border border-[#C88A52]/35 bg-[#C88A52]/10"
                            : "bg-[#14110F]/45"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="w-5 text-xs text-[#8E7F70]">{idx + 1}</span>
                          <span className="font-serif text-base text-[#D9CBB8]">
                            {entry.displayName}
                          </span>
                        </div>
                        <span className="text-xs text-[#8E7F70]">
                          {entry.totalBoards} glaze{entry.totalBoards === 1 ? "" : "s"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )
            ) : allTime.length === 0 ? (
              <p className="rounded-xl border border-[#D9CBB8]/8 bg-[#14110F]/40 px-4 py-6 text-center text-xs text-[#8E7F70]">
                Finish a ceramic board with a ledger name to appear here.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {allTime.map((entry, idx) => {
                  const isMe = entry.playerKey === currentPlayerKey;
                  return (
                    <li
                      key={`${entry.playerKey}-${idx}`}
                      className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-sm ${
                        isMe
                          ? "border border-[#C88A52]/35 bg-[#C88A52]/10"
                          : "bg-[#14110F]/45"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="w-5 text-xs text-[#8E7F70]">{idx + 1}</span>
                        <span className="font-serif text-base text-[#D9CBB8]">
                          {entry.displayName}
                        </span>
                      </div>
                      <span className="text-xs text-[#8E7F70]">
                        {entry.totalBoards} fired
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
