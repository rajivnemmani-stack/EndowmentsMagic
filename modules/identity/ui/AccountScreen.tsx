"use client";
import { useState } from "react";
import { useI18n } from "@/modules/platform/client";
import { useSession } from "./session";

export function AccountScreen() {
  const { me, refresh } = useSession();
  const { tr } = useI18n();
  const [f, setF] = useState({ current: "", next: "", again: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (f.next !== f.again) return setMsg({ ok: false, text: tr("The two new passwords don't match") });
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ current: f.current, next: f.next }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not change the password");
      setF({ current: "", next: "", again: "" });
      setMsg({ ok: true, text: tr("Password changed. Other devices have been signed out.") });
      await refresh();
    } catch (e2) {
      setMsg({ ok: false, text: tr(e2 instanceof Error ? e2.message : String(e2)) });
    } finally {
      setBusy(false);
    }
  }

  if (!me) return <div className="flex-1 bg-neutral-50" />;
  const field = "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm";
  return (
    <div className="flex flex-1 flex-col bg-neutral-50">
      <main className="mx-auto w-full max-w-lg space-y-6 p-6">
        {me.mustChangePassword && (
          <p className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
            {tr("Your administrator gave you a temporary password. Please choose your own to continue.")}
          </p>
        )}
        <section className="rounded-lg border border-neutral-200 bg-white p-5 text-sm">
          <dl className="grid grid-cols-3 gap-y-2">
            <dt className="text-neutral-500">{tr("Name")}</dt><dd className="col-span-2 font-medium">{me.displayName}</dd>
            <dt className="text-neutral-500">{tr("Username")}</dt><dd className="col-span-2 font-mono">{me.username}</dd>
            <dt className="text-neutral-500">{tr("Role")}</dt><dd className="col-span-2">{tr(me.role.name)}</dd>
          </dl>
        </section>
        <form onSubmit={submit} className="space-y-4 rounded-lg border border-neutral-200 bg-white p-5" data-testid="password-form">
          <h2 className="font-semibold">{tr("Change password")}</h2>
          <input type="password" placeholder={tr("Current password")} autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} className={field} name="current" required />
          <input type="password" placeholder={tr("New password (at least 8 characters)")} autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} className={field} name="next" required minLength={8} />
          <input type="password" placeholder={tr("New password again")} autoComplete="new-password" value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} className={field} name="again" required />
          {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
          <button type="submit" disabled={busy} className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{tr("Change password")}</button>
        </form>
      </main>
    </div>
  );
}
