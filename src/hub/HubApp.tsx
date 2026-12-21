"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EarthenApp } from "@/components/earthen-app";
import {
  createHubBridge,
  isEmbeddedInHub,
  setHubAuthToken,
  type HubAuthSession,
} from "@/lib/hub-bridge";
import { HubNavigationProvider } from "./navigation";

export function HubApp() {
  const [pathname, setPathname] = useState("/");
  const [hubSession, setHubSession] = useState<HubAuthSession | null>(null);
  const embedded = useMemo(() => isEmbeddedInHub(), []);
  const bridgeRef = useRef<ReturnType<typeof createHubBridge> | null>(null);

  useEffect(() => {
    let active = true;
    const bridge = createHubBridge({
      onAuthChange(session) {
        if (!active) return;
        setHubAuthToken(session?.accessToken ?? null);
        setHubSession(session);
      },
    });
    bridgeRef.current = bridge;

    void bridge.getAuthSession().then((session) => {
      if (!active) return;
      setHubAuthToken(session?.accessToken ?? null);
      setHubSession(session);
    });

    return () => {
      active = false;
      bridge.destroy();
      bridgeRef.current = null;
    };
  }, []);

  const navigate = useCallback((href: string) => {
    const [rawPath = "/"] = href.split("?");
    setPathname(rawPath || "/");
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0 });
    }
  }, []);

  return (
    <HubNavigationProvider value={navigate}>
      {pathname === "/auth" ? (
        <main className="flex flex-1 flex-col items-center justify-center gap-4 bg-[#14110F] p-8 text-center text-[#D9CBB8]">
          <p className="max-w-sm text-sm text-[#8E7F70]">
            {hubSession
              ? `Signed in via Game Hub as ${hubSession.user.name || hubSession.user.email}. Manage your account from the Game Hub lobby.`
              : "Sign in from the Game Hub lobby to sync your kiln shelf across devices."}
          </p>
          <div className="flex items-center gap-2.5">
            {embedded && (
              <button
                type="button"
                onClick={() => bridgeRef.current?.exitToHub()}
                className="min-h-[44px] rounded-xl border border-[#C88A52]/40 bg-[#C88A52]/15 px-4 text-sm text-[#D9CBB8]"
              >
                Open Game Hub Lobby
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate("/")}
              className="min-h-[44px] rounded-xl border border-[#D9CBB8]/15 px-4 text-sm text-[#D9CBB8]"
            >
              Back to Earthen
            </button>
          </div>
        </main>
      ) : (
        <EarthenApp
          initialUser={
            hubSession
              ? {
                  id: hubSession.user.id,
                  email: hubSession.user.email,
                  displayName:
                    hubSession.user.name ||
                    hubSession.user.email.split("@")[0] ||
                    "Night Potter",
                }
              : null
          }
        />
      )}
    </HubNavigationProvider>
  );
}
