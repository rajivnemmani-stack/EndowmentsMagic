"use client";
import { useEffect, type ReactNode } from "react";
import { useSession } from "@/modules/identity/client";
import { useI18n, type MsgKey } from "@/modules/platform/client";
import { AppHeader } from "./AppHeader";
import { ApprovalToast } from "./ApprovalToast";

/** Every signed-in screen: header + menu on top, the screen below (filling the rest of the window). */
export function AppFrame({ title, children }: { title?: MsgKey; children: ReactNode }) {
  const { me } = useSession();
  const { t, configure } = useI18n();
  // language toggle and wording follow the active entity on every screen
  useEffect(() => {
    if (me) configure({ org: me.org });
  }, [me, configure]);
  return (
    <div className="flex h-dvh flex-col bg-neutral-50 print:block print:h-auto print:bg-white">
      <AppHeader title={title ? t(title) : undefined} />
      <div className="flex min-h-0 flex-1 flex-col print:block">{children}</div>
      <ApprovalToast />
    </div>
  );
}
