import { EarthenApp } from "@/components/earthen-app";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { ensureEarthenSchema, resolveUserDisplayName } from "@/lib/earthen-db";

export default async function Home() {
  let initialUser: { id: string; email: string; displayName: string } | null = null;

  try {
    const session = await getServerSession();
    if (session) {
      let displayName =
        session.user.name || session.user.email.split("@")[0] || "Night Potter";
      const sql = getSql();
      if (sql) {
        try {
          await ensureEarthenSchema(sql);
          displayName = await resolveUserDisplayName(
            sql,
            getSessionUserIds(session),
            displayName,
          );
        } catch {
          // Fall back to session name if DB is momentarily unavailable
        }
      }
      initialUser = {
        id: session.user.id,
        email: session.user.email,
        displayName,
      };
    }
  } catch {
    initialUser = null;
  }

  return <EarthenApp initialUser={initialUser} />;
}
