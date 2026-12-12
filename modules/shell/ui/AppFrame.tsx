"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useBusiness, useSession } from "@/modules/identity/client";
import { useI18n, type MsgKey } from "@/modules/platform/client";
import { AppHeader } from "./AppHeader";
import { ApprovalToast } from "./ApprovalToast";
import { homeFor, pathAllowed } from "./menu";

/** Every signed-in screen: header + menu on top, the screen below (filling the rest of the window). */
export function AppFrame({ title, children }: { title?: MsgKey; children: ReactNode }) {
  const { me, viewer } = useSession();
  const { kind } = useBusiness();
  const { t, lang, configure } = useI18n();
  const path = usePathname() ?? "/";
  const router = useRouter();
  // a screen that isn't part of this kind of business's app (an old link, a bookmark): go home
  const outside = !!me && !pathAllowed(kind, path);
  useEffect(() => {
    if (outside) router.replace(homeFor(viewer));
  }, [outside, viewer, router]);
  // language toggle and wording follow the active entity on every screen
  useEffect(() => {
    if (me) configure({ org: me.org });
  }, [me, configure]);
  // local names of master data, so lists the server sends (reports, charts) can show them
  useEffect(() => {
    if (!me || lang === "en") return;
    void fetch("/api/masters")
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => {
        if (m) configure({ units: m.units, names: [me.org, ...m.items, ...m.storages, ...m.categories] });
      })
      .catch(() => {}); // offline or no access: names simply stay in English
  }, [me, lang, configure]);
  return (
    <div className="flex h-dvh flex-col bg-neutral-50 print:block print:h-auto print:bg-white">
      <AppHeader title={title ? t(title) : undefined} />
      <SuspendedNotice />
      <div className="flex min-h-0 flex-1 flex-col print:block">{outside ? null : children}</div>
      <ApprovalToast />
    </div>
  );
}

/** A suspended business: say so on every screen, so nobody wonders why the menu is empty. */
function SuspendedNotice() {
  const { me } = useSession();
  const { tr } = useI18n();
  if (!me?.tenant.suspended) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-900 print:hidden" data-testid="suspended-banner">
      <b className="font-semibold">{tr("{name} is suspended.", { name: me.tenant.name })}</b>
      <span>{tr("Its screens are closed and nothing can be changed. Please contact the platform team to reactivate it.")}</span>
      {me.isPlatformAdmin && <Link href="/platform" className="font-semibold underline">{tr("Reactivate it")}</Link>}
    </div>
  );
}
