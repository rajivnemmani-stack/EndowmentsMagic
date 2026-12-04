"use client";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Permission } from "./permissions";
import type { MeDTO } from "./types";

/**
 * Who is signed in, and what their role allows — for showing/hiding UI only.
 * The server checks every request itself (lib/auth.ts), so this is never the security boundary.
 */
interface Session {
  me: MeDTO | null;
  loading: boolean;
  can: (p: Permission) => boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  switchTo: (username: string) => Promise<void>;
}

const Ctx = createContext<Session | null>(null);
const PUBLIC_PATHS = ["/login"];

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MeDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const path = usePathname() ?? "/";

  const refresh = useCallback(async () => {
    const res = await fetch("/api/auth/me", { cache: "no-store" });
    setMe(res.ok ? (await res.json()).me : null);
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void refresh();
  }, [refresh]);

  // route guard (UX only): signed-out → /login; temporary password → /account
  useEffect(() => {
    if (loading) return;
    const isPublic = PUBLIC_PATHS.some((p) => path.startsWith(p));
    if (!me && !isPublic) router.replace(`/login?next=${encodeURIComponent(path)}`);
    else if (me?.mustChangePassword && path !== "/account") router.replace("/account");
  }, [loading, me, path, router]);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    await refresh();
    router.replace("/login");
  }, [refresh, router]);

  const switchTo = useCallback(
    async (username: string) => {
      const res = await fetch("/api/auth/switch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username }),
      });
      if (!res.ok) throw new Error((await res.json()).message);
      // full reload: every screen re-reads data with the new user's permissions
      window.location.reload();
    },
    [],
  );

  const can = useCallback((p: Permission) => !!me?.permissions.includes(p), [me]);
  const value = useMemo(() => ({ me, loading, can, refresh, logout, switchTo }), [me, loading, can, refresh, logout, switchTo]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession outside SessionProvider");
  return v;
}

/** Wrap a screen: waits for the session, then shows a friendly message if the role lacks `permission`. */
export function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { me, loading, can } = useSession();
  if (loading || !me) return <div className="h-dvh bg-neutral-50" />;
  if (!can(permission))
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-3 bg-neutral-50 text-center" data-testid="no-access">
        <p className="text-lg font-semibold">You don&apos;t have access to this screen</p>
        <p className="text-sm text-neutral-600">
          Signed in as <b>{me.displayName}</b> ({me.role.name}). Ask an administrator if you need it.
        </p>
        <a href="/" className="text-sm text-brand hover:underline">Go to home</a>
      </div>
    );
  return <>{children}</>;
}
