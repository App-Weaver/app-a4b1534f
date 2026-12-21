import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { isValidLocalDateKey } from "@/lib/date";
import {
  ensureEarthenSchema,
  resolveUserDisplayName,
  sanitizeDisplayName,
  sanitizeGuestId,
} from "@/lib/earthen-db";

export async function POST(request: NextRequest) {
  let body: {
    glazeId?: unknown;
    glazeName?: unknown;
    corners?: unknown;
    mode?: unknown;
    localDate?: unknown;
    guestId?: unknown;
    displayName?: unknown;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const glazeId =
    typeof body.glazeId === "string" && body.glazeId.trim().length > 0
      ? body.glazeId.trim().slice(0, 64)
      : null;
  const glazeName =
    typeof body.glazeName === "string" && body.glazeName.trim().length > 0
      ? body.glazeName.trim().slice(0, 64)
      : null;
  const mode = body.mode === "daily" ? "daily" : "wind-down";
  const localDate = isValidLocalDateKey(body.localDate) ? body.localDate : null;

  const corners =
    Array.isArray(body.corners) &&
    body.corners.length === 4 &&
    body.corners.every(
      (c) => typeof c === "string" && /^#[0-9A-Fa-f]{6}$/.test(c),
    )
      ? (body.corners as [string, string, string, string])
      : null;

  if (!glazeId || !glazeName || !corners || !localDate) {
    return NextResponse.json(
      { error: "Missing or invalid board completion details." },
      { status: 400 },
    );
  }

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({ saved: false, dbConfigured: false });
  }

  try {
    await ensureEarthenSchema(sql);
    const session = await getServerSession();

    let playerKey: string;
    let userId: string | null = null;
    let displayName: string;

    if (session) {
      const userIds = getSessionUserIds(session);
      userId = session.user.id;
      playerKey = `user:${session.user.id}`;
      displayName = await resolveUserDisplayName(
        sql,
        userIds,
        session.user.name || session.user.email.split("@")[0] || "Night Potter",
      );
    } else {
      const guestId = sanitizeGuestId(body.guestId);
      const guestName = sanitizeDisplayName(body.displayName);
      if (!guestId || !guestName) {
        return NextResponse.json({
          saved: false,
          reason: "guest_name_required",
        });
      }
      playerKey = `guest:${guestId}`;
      displayName = guestName;
    }

    const cornersJson = JSON.stringify(corners);

    let inserted = false;
    if (mode === "daily") {
      const rows = await sql`
        INSERT INTO earthen_completions (
          player_key, user_id, display_name, glaze_id, glaze_name, corners_json, mode, local_date
        )
        VALUES (
          ${playerKey}, ${userId}, ${displayName}, ${glazeId}, ${glazeName}, ${cornersJson}, 'daily', ${localDate}
        )
        ON CONFLICT (player_key, local_date) WHERE mode = 'daily'
        DO NOTHING
        RETURNING id
      `;
      inserted = rows.length > 0;
    } else {
      await sql`
        INSERT INTO earthen_completions (
          player_key, user_id, display_name, glaze_id, glaze_name, corners_json, mode, local_date
        )
        VALUES (
          ${playerKey}, ${userId}, ${displayName}, ${glazeId}, ${glazeName}, ${cornersJson}, 'wind-down', ${localDate}
        )
      `;
      inserted = true;
    }

    if (inserted) {
      const dailyInc = mode === "daily" ? 1 : 0;
      await sql`
        INSERT INTO earthen_players (
          player_key, user_id, display_name, total_boards, daily_boards, last_local_date, updated_at
        )
        VALUES (
          ${playerKey}, ${userId}, ${displayName}, 1, ${dailyInc}, ${localDate}, NOW()
        )
        ON CONFLICT (player_key)
        DO UPDATE SET
          display_name = EXCLUDED.display_name,
          user_id = COALESCE(earthen_players.user_id, EXCLUDED.user_id),
          total_boards = earthen_players.total_boards + 1,
          daily_boards = earthen_players.daily_boards + ${dailyInc},
          last_local_date = EXCLUDED.last_local_date,
          updated_at = NOW()
      `;
    }

    return NextResponse.json({
      saved: true,
      inserted,
      displayName,
    });
  } catch {
    return NextResponse.json(
      { error: "Could not save completion." },
      { status: 500 },
    );
  }
}
