import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { ensureEarthenSchema } from "@/lib/earthen-db";
import type { GameProgressReport } from "@/lib/hub-bridge";

/**
 * Standardized hub summary endpoint pulled by The Margin on launch, foreground,
 * sign-in, and game return so external browser play syncs into the native hub.
 */
export async function GET(req: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json(
      { synced: false, reason: "unauthorized", reports: [] as GameProgressReport[] },
      { status: 401 },
    );
  }

  const rawDays = Number(req.nextUrl.searchParams.get("days") ?? 14);
  const days = Number.isFinite(rawDays) ? Math.min(60, Math.max(1, Math.floor(rawDays))) : 14;

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({
      synced: true,
      days,
      reports: [] as GameProgressReport[],
    });
  }

  try {
    await ensureEarthenSchema(sql);
    const userIds = getSessionUserIds(session);

    const rows = await sql`
      SELECT
        local_date,
        COUNT(*)::int AS boards_count,
        BOOL_OR(mode = 'daily') AS daily_solved,
        MAX(glaze_name) AS latest_glaze,
        MAX(completed_at) AS latest_at
      FROM earthen_completions
      WHERE user_id = ANY(${userIds})
        AND completed_at >= NOW() - (${days}::text || ' days')::interval
      GROUP BY local_date
      ORDER BY local_date DESC
    `;

    const reports: GameProgressReport[] = rows.map((row) => {
      const boardsCount = Number(row.boards_count ?? 1);
      const dailySolved = Boolean(row.daily_solved);
      return {
        date: String(row.local_date),
        status: "solved",
        summaryNote: dailySolved
          ? `Tonight's glaze & ${boardsCount} board${boardsCount === 1 ? "" : "s"} fired`
          : `${boardsCount} ceramic board${boardsCount === 1 ? "" : "s"} fired`,
        metrics: {
          score: boardsCount,
        },
        updatedAt: new Date(String(row.latest_at)).toISOString(),
      };
    });

    return NextResponse.json({
      synced: true,
      days,
      reports,
    });
  } catch {
    return NextResponse.json({
      synced: false,
      days,
      reports: [] as GameProgressReport[],
    });
  }
}
