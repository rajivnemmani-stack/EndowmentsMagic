"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { fillNodes, useI18n } from "@/modules/platform/client";
import { useSession } from "./session";

/** Big, plain sign-in: username + password, clear errors, Enter submits. */
export function LoginScreen() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const { me, refresh } = useSession();
  const { tr } = useI18n();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message ?? "Could not sign in");
      await refresh();
      router.replace(body.me?.mustChangePassword ? "/account" : next);
    } catch (e2) {
      setErr(tr(e2 instanceof Error ? e2.message : "Could not sign in — check the internet connection"));
    } finally {
      setBusy(false);
    }
  }

  const field = "w-full rounded-md border border-neutral-300 px-3 py-2.5 text-base focus:border-brand focus:outline-none focus:ring-2 focus:ring-orange-200";
  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-orange-900 to-orange-600 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-xl bg-white p-7 shadow-2xl" data-testid="login-form">
        <div>
          <h1 className="text-xl font-semibold">{tr("Sign in")}</h1>
          <p className="text-sm text-neutral-500">{tr("Use your username or email, and your password.")}</p>
        </div>
        {me && !me.authRequired && (
          <p className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {fillNodes(tr("Test setup: sign-in is optional. You are already using the app as {name}."), { name: <b>{me.displayName}</b> })}
          </p>
        )}
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-neutral-700">{tr("Username or email")}</span>
          <input autoFocus autoCapitalize="none" autoComplete="username" spellCheck={false} value={username}
            onChange={(e) => setUsername(e.target.value)} className={field} name="username" required />
        </label>
        <label className="block text-sm">
          <span className="mb-1 flex items-baseline justify-between">
            <span className="font-medium text-neutral-700">{tr("Password")}</span>
            <Link href="/forgot" className="text-xs text-brand hover:underline" data-testid="forgot-link">{tr("Forgot password?")}</Link>
          </span>
          <div className="relative">
            <input type={show ? "text" : "password"} autoComplete="current-password" value={password}
              onChange={(e) => setPassword(e.target.value)} className={`${field} pr-16`} name="password" required />
            <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-100">
              {show ? tr("Hide") : tr("Show")}
            </button>
          </div>
        </label>
        {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-md bg-brand py-2.5 text-base font-semibold text-white hover:opacity-90 disabled:opacity-50">
          {busy ? tr("Signing in…") : tr("Sign in")}
        </button>
      </form>
    </main>
  );
}

/** Only same-site paths ("/sales"), never "//other.site" or "/\\other.site" (open redirect). */
function safeNext(n: string | null): string {
  return n && /^\/(?![/\\])/.test(n) ? n : "/";
}
