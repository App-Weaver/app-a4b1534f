import type { NeonQueryFunction } from "@neondatabase/serverless";

let schemaPromise: Promise<void> | null = null;

export function sanitizeDisplayName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // Remove control characters and collapse internal whitespace
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length < 1 || cleaned.length > 24) return null;
  return cleaned;
}

export function sanitizeGuestId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(trimmed)) return null;
  return trimmed;
}

export async function ensureEarthenSchema(
  sql: NeonQueryFunction<false, false>,
): Promise<void> {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS earthen_profiles (
          user_id TEXT PRIMARY KEY,
          display_name TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS earthen_players (
          player_key TEXT PRIMARY KEY,
          user_id TEXT,
          display_name TEXT NOT NULL,
          total_boards INTEGER NOT NULL DEFAULT 0,
          daily_boards INTEGER NOT NULL DEFAULT 0,
          last_local_date TEXT,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS earthen_completions (
          id SERIAL PRIMARY KEY,
          player_key TEXT NOT NULL,
          user_id TEXT,
          display_name TEXT NOT NULL,
          glaze_id TEXT NOT NULL,
          glaze_name TEXT NOT NULL,
          corners_json TEXT NOT NULL,
          mode TEXT NOT NULL,
          local_date TEXT NOT NULL,
          completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE UNIQUE INDEX IF NOT EXISTS earthen_completions_daily_unique
        ON earthen_completions (player_key, local_date)
        WHERE mode = 'daily'
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS earthen_completions_user_idx
        ON earthen_completions (user_id, completed_at DESC)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS earthen_completions_date_mode_idx
        ON earthen_completions (local_date, mode, completed_at DESC)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS earthen_players_boards_idx
        ON earthen_players (total_boards DESC, updated_at DESC)
      `;
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;
}

export async function resolveUserDisplayName(
  sql: NeonQueryFunction<false, false>,
  userIds: string[],
  fallbackName: string,
): Promise<string> {
  if (userIds.length > 0) {
    const rows = await sql`
      SELECT display_name
      FROM earthen_profiles
      WHERE user_id = ANY(${userIds})
      ORDER BY updated_at DESC
      LIMIT 1
    `;
    const first = rows[0];
    if (first && typeof first.display_name === "string" && first.display_name.trim()) {
      return first.display_name.trim();
    }
  }
  return sanitizeDisplayName(fallbackName) ?? "Night Potter";
}
