import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { isValidLocalDateKey } from "@/lib/date";
import {
  ensureEarthenSchema,
  sanitizeDisplayName,
  sanitizeGuestId,
} from "@/lib/earthen-db";

export async function GET(request: NextRequest) {
  const rawDate = request.nextUrl.searchParams.get("date");
  const dateKey = isValidLocalDateKey(rawDate)
    ? rawDate
    : new Date().toISOString().slice(0, 10);

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({
      dbConfigured: false,
      date: dateKey,
      tonight: [],
      allTime: [],
    });
  }

  try {
    await ensureEarthenSchema(sql);

    const tonightRows = await sql`
      SELECT
        c.player_key,
        COALESCE(p.display_name, c.display_name) AS display_name,
        c.glaze_name,
        c.completed_at,
        COALESCE(p.total_boards, 1) AS total_boards
      FROM earthen_completions c
      LEFT JOIN earthen_players p ON p.player_key = c.player_key
      WHERE c.mode = 'daily' AND c.local_date = ${dateKey}
      ORDER BY c.completed_at ASC
      LIMIT 30
    `;

    const allTimeRows = await sql`
      SELECT
        player_key,
        display_name,
        total_boards,
        daily_boards,
        last_local_date
      FROM earthen_players
      WHERE total_boards > 0
      ORDER BY total_boards DESC, updated_at DESC
      LIMIT 30
    `;

    return NextResponse.json({
      dbConfigured: true,
      date: dateKey,
      tonight: tonightRows.map((row) => ({
        playerKey: String(row.player_key),
        displayName: String(row.display_name),
        glazeName: String(row.glaze_name),
        completedAt: String(row.completed_at),
        totalBoards: Number(row.total_boards ?? 1),
      })),
      allTime: allTimeRows.map((row) => ({
        playerKey: String(row.player_key),
        displayName: String(row.display_name),
        totalBoards: Number(row.total_boards ?? 0),
        dailyBoards: Number(row.daily_boards ?? 0),
        lastLocalDate: row.last_local_date ? String(row.last_local_date) : null,
      })),
    });
  } catch {
    return NextResponse.json(
      { error: "Could not load leaderboard." },
      { status: 500 },
    );
  }
}

export async function PUT(request: NextRequest) {
  let body: { guestId?: unknown; displayName?: unknown; localBoards?: unknown; localDate?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const guestId = sanitizeGuestId(body.guestId);
  const displayName = sanitizeDisplayName(body.displayName);
  if (!guestId || !displayName) {
    return NextResponse.json(
      { error: "Valid guest ID and display name (1-24 characters) are required." },
      { status: 400 },
    );
  }

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({ saved: false, dbConfigured: false, displayName });
  }

  try {
    await ensureEarthenSchema(sql);
    const playerKey = `guest:${guestId}`;
    const localBoards =
      typeof body.localBoards === "number" && Number.isFinite(body.localBoards)
        ? Math.max(0, Math.min(500, Math.floor(body.localBoards)))
        : 0;
    const localDate = isValidLocalDateKey(body.localDate) ? body.localDate : null;

    await sql`
      INSERT INTO earthen_players (
        player_key, user_id, display_name, total_boards, daily_boards, last_local_date, updated_at
      )
      VALUES (
        ${playerKey}, NULL, ${displayName}, ${localBoards}, 0, ${localDate}, NOW()
      )
      ON CONFLICT (player_key)
      DO UPDATE SET
        display_name = EXCLUDED.display_name,
        total_boards = GREATEST(earthen_players.total_boards, EXCLUDED.total_boards),
        updated_at = NOW()
    `;

    await sql`
      UPDATE earthen_completions
      SET display_name = ${displayName}
      WHERE player_key = ${playerKey}
    `;

    return NextResponse.json({
      saved: true,
      dbConfigured: true,
      displayName,
    });
  } catch {
    return NextResponse.json(
      { error: "Could not update guest display name." },
      { status: 500 },
    );
  }
}
