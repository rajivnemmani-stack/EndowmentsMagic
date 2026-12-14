"use client";
import { ENTITY_KEY, fillNodes, useI18n, type Vars } from "@/modules/platform/client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { businessKind, type BusinessKind, type WordKey, wordsFor } from "../business";
import type { Permission } from "../permissions";
import type { MeDTO } from "../types";

/**
 * Who is signed in, and what their role allows — for showing/hiding UI only.
 * The server checks every request itself (lib/auth.ts), so this is never the security boundary.
 */
interface Session {
  me: MeDTO | null;
  loading: boolean;
  can: (p: Permission) => boolean;
  /** what the menu needs: permissions, the business's modules, platform operator or not */
  viewer: { can: (p: Permission) => boolean; modules: string[]; isPlatformAdmin: boolean };
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  switchTo: (username: string) => Promise<void>;
  /** change the entity (temple / unit) being worked in */
  switchEntity: (orgId: number) => Promise<void>;
}

const Ctx = createContext<Session | null>(null);
const PUBLIC_PATHS = ["/login", "/forgot", "/reset", "/invite"];

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MeDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  const refresh = useCallback(async () => {
    const res = await fetch("/api/auth/me", { cache: "no-store" });
    const next: MeDTO | null = res.ok ? (await res.json()).me : null;
    // remember the entity on this device: drafts and queued actions are kept per entity
    if (next) localStorage.setItem(ENTITY_KEY, String(next.entity.id));
    setMe(next);
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void refresh();
  }, [refresh]);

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

  const switchEntity = useCallback(async (orgId: number) => {
    const res = await fetch("/api/auth/entity", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ orgId }),
    });
    if (!res.ok) throw new Error((await res.json()).message);
    localStorage.setItem(ENTITY_KEY, String(orgId));
    // full reload: every screen re-reads the new entity's data
    window.location.reload();
  }, []);

  const can = useCallback((p: Permission) => !!me?.permissions.includes(p), [me]);
  const viewer = useMemo(() => ({ can, modules: me?.tenant.modules ?? [], isPlatformAdmin: !!me?.isPlatformAdmin }), [can, me]);
  const value = useMemo(() => ({ me, loading, can, viewer, refresh, logout, switchTo, switchEntity }), [me, loading, can, viewer, refresh, logout, switchTo, switchEntity]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <Suspense fallback={null}>
        <RouteGuard me={me} loading={loading} />
      </Suspense>
    </Ctx.Provider>
  );
}

/** Route guard (UX only): signed-out → /login; temporary password → /account. Own Suspense boundary: reads the URL. */
function RouteGuard({ me, loading }: { me: MeDTO | null; loading: boolean }) {
  const router = useRouter();
  const path = usePathname() ?? "/";
  useEffect(() => {
    if (loading) return;
    const isPublic = PUBLIC_PATHS.some((p) => path.startsWith(p));
    if (!me && !isPublic) router.replace(`/login?next=${encodeURIComponent(path)}`);
    else if (me?.mustChangePassword && path !== "/account") router.replace("/account");
  }, [loading, me, path, router]);
  return null;
}

const noSubscribe = () => () => {};
const SIGNED_OUT_CAN = () => false;

export function useSession(): Session {
  const v = useContext(Ctx);
  // While a part of the page is still hydrating it must render what the server did (no one signed
  // in yet), even if the session arrived first: else React throws the page's HTML away and
  // logs a hydration error. Right after, it renders again with the session.
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  if (!v) throw new Error("useSession outside SessionProvider");
  if (!hydrated && v.me) return { ...v, me: null, loading: true, can: SIGNED_OUT_CAN, viewer: { can: SIGNED_OUT_CAN, modules: [], isPlatformAdmin: false } };
  return v;
}

/**
 * The kind of business being worked in, and its words (see ../business.ts). `w("productsTab")`
 * gives the translated word; until the session loads it is a temple, as before.
 */
export function useBusiness(): {
  kind: BusinessKind;
  trade: boolean;
  /** a shop without the approvals module: its owner says OK on Home (no approvals screen), as the server decides */
  ownerOks: boolean;
  w: (key: WordKey, vars?: Vars) => string;
} {
  const { me } = useSession();
  const { tr } = useI18n();
  const kind = businessKind(me?.tenant.modules ?? []);
  const words = useMemo(() => wordsFor(kind), [kind]);
  const w = useCallback((key: WordKey, vars?: Vars) => tr(words[key], vars), [tr, words]);
  return { kind, trade: kind === "trade", ownerOks: kind === "trade" && !(me?.tenant.modules ?? []).includes("approvals"), w };
}

/** Wrap a screen: waits for the session, then shows a friendly message if the role lacks `permission`. */
export function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { me, loading, can } = useSession();
  const { tr } = useI18n();
  if (loading || !me) return <div className="flex-1 bg-neutral-50" />;
  if (!can(permission))
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-neutral-50 text-center" data-testid="no-access">
        <p className="text-lg font-semibold">{tr("You don't have access to this screen")}</p>
        <p className="text-sm text-neutral-600">
          {fillNodes(tr("Signed in as {name} ({role}). Ask an administrator if you need it."), { name: <b>{me.displayName}</b>, role: tr(me.role.name) })}
        </p>
        <Link href="/" className="text-sm text-brand hover:underline">{tr("Go to home")}</Link>
      </div>
    );
  return <>{children}</>;
}
