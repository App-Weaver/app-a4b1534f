import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import {
  ensureEarthenSchema,
  resolveUserDisplayName,
  sanitizeDisplayName,
} from "@/lib/earthen-db";

export async function GET() {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 200 });
  }

  const sql = getSql();
  const userIds = getSessionUserIds(session);

  if (!sql) {
    return NextResponse.json({
      authenticated: true,
      dbConfigured: false,
      user: {
        id: session.user.id,
        email: session.user.email,
        displayName: sanitizeDisplayName(session.user.name) ?? "Night Potter",
      },
      glazes: [],
      totalBoards: 0,
    });
  }

  try {
    await ensureEarthenSchema(sql);
    const displayName = await resolveUserDisplayName(
      sql,
      userIds,
      session.user.name || session.user.email.split("@")[0] || "Night Potter",
    );

    const completions = await sql`
      SELECT glaze_id, glaze_name, corners_json, mode, local_date, completed_at
      FROM earthen_completions
      WHERE user_id = ANY(${userIds})
      ORDER BY completed_at DESC
      LIMIT 60
    `;

    const countRows = await sql`
      SELECT COUNT(*)::int AS total
      FROM earthen_completions
      WHERE user_id = ANY(${userIds})
    `;

    const totalBoards = Number(countRows[0]?.total ?? 0);

    return NextResponse.json({
      authenticated: true,
      dbConfigured: true,
      user: {
        id: session.user.id,
        email: session.user.email,
        displayName,
      },
      totalBoards,
      glazes: completions.map((row) => {
        let corners: [string, string, string, string] = [
          "#9E4F3A",
          "#C7A882",
          "#38261E",
          "#8A663B",
        ];
        try {
          const parsed = JSON.parse(String(row.corners_json));
          if (Array.isArray(parsed) && parsed.length === 4) {
            corners = parsed as [string, string, string, string];
          }
        } catch {
          // Keep fallback
        }
        return {
          id: String(row.glaze_id),
          name: String(row.glaze_name),
          corners,
          mode: String(row.mode),
          localDate: String(row.local_date),
          completedAt: String(row.completed_at),
        };
      }),
    });
  } catch {
    return NextResponse.json(
      { error: "Could not load profile." },
      { status: 500 },
    );
  }
}

export async function PUT(request: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  let body: { displayName?: unknown };
  try {
    body = (await request.json()) as { displayName?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const displayName = sanitizeDisplayName(body.displayName);
  if (!displayName) {
    return NextResponse.json(
      { error: "Display name must be 1 to 24 characters." },
      { status: 400 },
    );
  }

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({
      saved: false,
      dbConfigured: false,
      displayName,
    });
  }

  try {
    await ensureEarthenSchema(sql);
    const userIds = getSessionUserIds(session);

    await sql`
      INSERT INTO earthen_profiles (user_id, display_name, updated_at)
      VALUES (${session.user.id}, ${displayName}, NOW())
      ON CONFLICT (user_id)
      DO UPDATE SET display_name = EXCLUDED.display_name, updated_at = NOW()
    `;

    // Reflect updated display name across leaderboard & completions
    await sql`
      UPDATE earthen_players
      SET display_name = ${displayName}, updated_at = NOW()
      WHERE user_id = ANY(${userIds}) OR player_key = ${`user:${session.user.id}`}
    `;

    await sql`
      UPDATE earthen_completions
      SET display_name = ${displayName}
      WHERE user_id = ANY(${userIds}) OR player_key = ${`user:${session.user.id}`}
    `;

    return NextResponse.json({
      saved: true,
      dbConfigured: true,
      displayName,
    });
  } catch {
    return NextResponse.json(
      { error: "Could not save display name." },
      { status: 500 },
    );
  }
}
