"use client";

import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CORNER_INDICES, type TileItem } from "@/lib/glazes";
import { earthenAudio, triggerHaptic } from "@/lib/audio";

interface CeramicBoardProps {
  tiles: TileItem[];
  isFused: boolean;
  isDealing: boolean;
  nudgePair: { fromIndex: number; targetIndex: number } | null;
  onSwap: (indexA: number, indexB: number) => void;
  onTapFused?: () => void;
}

interface DragState {
  pointerId: number;
  sourceIndex: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  tileWidth: number;
  tileHeight: number;
  offsetX: number;
  offsetY: number;
  isDragging: boolean;
  hoverIndex: number | null;
}

const DRAG_THRESHOLD_PX = 7;

export function CeramicBoard({
  tiles,
  isFused,
  isDealing,
  nudgePair,
  onSwap,
  onTapFused,
}: CeramicBoardProps) {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [recentSwap, setRecentSwap] = useState<[number, number] | null>(null);
  const [knockCorner, setKnockCorner] = useState<number | null>(null);

  const swapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const knockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerSwapVisual = useCallback((a: number, b: number) => {
    setRecentSwap([a, b]);
    if (swapTimerRef.current) clearTimeout(swapTimerRef.current);
    swapTimerRef.current = setTimeout(() => setRecentSwap(null), 320);
  }, []);

  const hitTestBoardCell = useCallback(
    (clientX: number, clientY: number): number | null => {
      const board = boardRef.current;
      if (!board) return null;
      const rect = board.getBoundingClientRect();
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return null;
      }
      const col = Math.min(
        4,
        Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * 5)),
      );
      const row = Math.min(
        4,
        Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * 5)),
      );
      return row * 5 + col;
    },
    [],
  );

  const handleTilePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
    index: number,
  ) => {
    earthenAudio.unlock();

    if (isFused) {
      onTapFused?.();
      return;
    }

    if (CORNER_INDICES.has(index)) {
      earthenAudio.playCornerKnock();
      setKnockCorner(index);
      if (knockTimerRef.current) clearTimeout(knockTimerRef.current);
      knockTimerRef.current = setTimeout(() => setKnockCorner(null), 240);
      return;
    }

    event.preventDefault();
    const targetRect = event.currentTarget.getBoundingClientRect();

    try {
      boardRef.current?.setPointerCapture(event.pointerId);
    } catch {
      // Ignore pointer capture errors on synthetic events
    }

    setDragState({
      pointerId: event.pointerId,
      sourceIndex: index,
      startX: event.clientX,
      startY: event.clientY,
      currentX: event.clientX,
      currentY: event.clientY,
      tileWidth: targetRect.width,
      tileHeight: targetRect.height,
      offsetX: event.clientX - targetRect.left,
      offsetY: event.clientY - targetRect.top,
      isDragging: false,
      hoverIndex: null,
    });
  };

  const handleBoardPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    event.preventDefault();

    const dx = event.clientX - dragState.startX;
    const dy = event.clientY - dragState.startY;
    const dist = Math.hypot(dx, dy);

    if (!dragState.isDragging && dist < DRAG_THRESHOLD_PX) {
      return;
    }

    if (!dragState.isDragging) {
      earthenAudio.playPickup();
      triggerHaptic(2);
      setSelectedIndex(null);
    }

    const cell = hitTestBoardCell(event.clientX, event.clientY);
    const validHover =
      cell !== null && cell !== dragState.sourceIndex && !CORNER_INDICES.has(cell)
        ? cell
        : null;

    setDragState({
      ...dragState,
      isDragging: true,
      currentX: event.clientX,
      currentY: event.clientY,
      hoverIndex: validHover,
    });
  };

  const finishPointer = (
    event: ReactPointerEvent<HTMLDivElement>,
    cancelled = false,
  ) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;

    try {
      boardRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore
    }

    const current = dragState;
    setDragState(null);

    if (cancelled || isFused) return;

    if (current.isDragging) {
      if (
        current.hoverIndex !== null &&
        current.hoverIndex !== current.sourceIndex &&
        !CORNER_INDICES.has(current.hoverIndex)
      ) {
        triggerSwapVisual(current.sourceIndex, current.hoverIndex);
        onSwap(current.sourceIndex, current.hoverIndex);
      } else {
        // Gentle stone settle when released back onto its own cell
        earthenAudio.playStoneSettle();
      }
      return;
    }

    // Tap-to-Swap interaction
    const tapped = current.sourceIndex;
    if (selectedIndex === null) {
      setSelectedIndex(tapped);
      earthenAudio.playPickup();
      triggerHaptic(2);
    } else if (selectedIndex === tapped) {
      setSelectedIndex(null);
      earthenAudio.playStoneSettle();
    } else {
      const from = selectedIndex;
      setSelectedIndex(null);
      triggerSwapVisual(from, tapped);
      onSwap(from, tapped);
    }
  };

  const getFusedCornerRadius = (index: number): string => {
    if (!isFused) return "7px";
    if (index === 0) return "10px 0 0 0";
    if (index === 4) return "0 10px 0 0";
    if (index === 20) return "0 0 0 10px";
    if (index === 24) return "0 0 10px 0";
    return "0px";
  };

  const draggingTile =
    dragState && dragState.isDragging ? tiles[dragState.sourceIndex] : null;

  return (
    <div className="relative flex w-full items-center justify-center">
      <div
        ref={boardRef}
        role="grid"
        aria-label="5 by 5 ceramic glaze gradient puzzle"
        onPointerMove={handleBoardPointerMove}
        onPointerUp={(e) => finishPointer(e, false)}
        onPointerCancel={(e) => finishPointer(e, true)}
        className="earthen-board-tray relative aspect-square w-full max-w-[min(92vw,416px)] select-none overflow-hidden rounded-[14px]"
        style={{
          touchAction: "none",
          backgroundColor: "var(--earthen-surface, #1C1714)",
          padding: isFused ? "0px" : "7px",
          transition:
            "padding 700ms cubic-bezier(0.22, 1, 0.36, 1), background-color 900ms ease, opacity 400ms ease",
          opacity: isDealing ? 0.15 : 1,
        }}
      >
        <div
          className="grid h-full w-full grid-cols-5 grid-rows-5"
          style={{
            gap: isFused ? "0px" : "5px",
            transition: "gap 700ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          {tiles.map((tile, index) => {
            const isCorner = CORNER_INDICES.has(index);
            const isSelected = !isFused && selectedIndex === index;
            const isDragSource =
              Boolean(dragState?.isDragging) && dragState?.sourceIndex === index;
            const isDragHover =
              Boolean(dragState?.isDragging) && dragState?.hoverIndex === index;
            const isNudged =
              !isFused &&
              nudgePair !== null &&
              (nudgePair.fromIndex === index || nudgePair.targetIndex === index);
            const isRecentlySwapped =
              !isFused &&
              recentSwap !== null &&
              (recentSwap[0] === index || recentSwap[1] === index);
            const isKnocked = knockCorner === index;

            return (
              <div
                key={`${index}-${tile.solvedIndex}`}
                role="gridcell"
                aria-label={
                  isCorner
                    ? `Anchored corner ceramic tile`
                    : `Movable ceramic tile ${index + 1}`
                }
                aria-selected={isSelected}
                onPointerDown={(e) => handleTilePointerDown(e, index)}
                className={[
                  "earthen-tile relative flex items-center justify-center",
                  isCorner ? "cursor-default" : "cursor-grab active:cursor-grabbing",
                  isRecentlySwapped ? "animate-earthen-swap" : "",
                  isNudged ? "animate-earthen-nudge" : "",
                  isKnocked ? "animate-earthen-knock" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                style={{
                  backgroundColor: tile.hex,
                  borderRadius: getFusedCornerRadius(index),
                  filter:
                    "brightness(var(--earthen-tile-brightness, 1)) sepia(var(--earthen-tile-sepia, 0))",
                  transform: isSelected
                    ? "scale(1.06)"
                    : isDragHover
                      ? "scale(0.95)"
                      : "scale(1)",
                  opacity: isDragSource ? 0.24 : 1,
                  zIndex: isSelected ? 20 : isNudged ? 15 : 1,
                  boxShadow: isFused
                    ? "none"
                    : isSelected
                      ? "0 0 0 2px #C88A52, 0 8px 20px rgba(0, 0, 0, 0.45), inset 1px 1px 0 rgba(255, 240, 220, 0.22)"
                      : isDragHover
                        ? "0 0 0 2px rgba(200, 138, 82, 0.72), inset 1px 1px 0 rgba(255, 240, 220, 0.16)"
                        : "inset 1px 1px 0 rgba(255, 240, 220, 0.16), inset -1.5px -2px 3px rgba(8, 5, 3, 0.34), 0 1px 2px rgba(0, 0, 0, 0.22)",
                  transition:
                    "border-radius 700ms cubic-bezier(0.22, 1, 0.36, 1), transform 220ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 300ms ease, opacity 180ms ease, filter 900ms ease",
                }}
              >
                {/* Subtle ceramic glaze specular sheen */}
                {!isFused && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      borderRadius: "inherit",
                      background:
                        "linear-gradient(145deg, rgba(255, 244, 228, 0.08) 0%, rgba(255, 244, 228, 0) 48%, rgba(0, 0, 0, 0.1) 100%)",
                    }}
                  />
                )}

                {/* Locked corner anchor dimple / matte pin dot */}
                {isCorner && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none h-[6px] w-[6px] rounded-full transition-opacity duration-700"
                    style={{
                      backgroundColor: "rgba(18, 14, 12, 0.44)",
                      boxShadow:
                        "0 0.5px 0 rgba(255, 240, 220, 0.24), inset 0 1px 1px rgba(0, 0, 0, 0.35)",
                      opacity: isFused ? 0 : 0.85,
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* Candlelit shimmer sweep across fused mosaic */}
        {isFused && (
          <div
            aria-hidden="true"
            className="animate-earthen-shimmer pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(115deg, transparent 20%, rgba(235, 212, 180, 0.16) 46%, rgba(200, 138, 82, 0.12) 54%, transparent 80%)",
            }}
          />
        )}
      </div>

      {/* Floating lifted tile during drag-and-drop */}
      {draggingTile && dragState && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed left-0 top-0 z-50 rounded-[8px]"
          style={{
            width: `${dragState.tileWidth}px`,
            height: `${dragState.tileHeight}px`,
            backgroundColor: draggingTile.hex,
            filter:
              "brightness(var(--earthen-tile-brightness, 1)) sepia(var(--earthen-tile-sepia, 0))",
            transform: `translate3d(${dragState.currentX - dragState.offsetX}px, ${dragState.currentY - dragState.offsetY}px, 0) scale(1.09)`,
            boxShadow:
              "0 0 0 1.5px rgba(200, 138, 82, 0.65), 0 14px 30px rgba(0, 0, 0, 0.55), inset 1px 1px 0 rgba(255, 240, 220, 0.24)",
            willChange: "transform",
          }}
        />
      )}
    </div>
  );
}
