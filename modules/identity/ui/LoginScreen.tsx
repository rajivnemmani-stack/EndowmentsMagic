"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useSession } from "./session";

/** Big, plain sign-in: username + password, clear errors, Enter submits. */
export function LoginScreen() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const { me, refresh } = useSession();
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
      setErr(e2 instanceof Error ? e2.message : "Could not sign in — check the internet connection");
    } finally {
      setBusy(false);
    }
  }

  const field = "w-full rounded-md border border-neutral-300 px-3 py-2.5 text-base focus:border-brand focus:outline-none focus:ring-2 focus:ring-orange-200";
  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-orange-900 to-orange-600 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-xl bg-white p-7 shadow-2xl" data-testid="login-form">
        <div>
          <h1 className="text-xl font-semibold">Sign in</h1>
          <p className="text-sm text-neutral-500">Use the username and password your administrator gave you.</p>
        </div>
        {me && !me.authRequired && (
          <p className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Test setup: sign-in is optional. You are already using the app as <b>{me.displayName}</b>.
          </p>
        )}
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-neutral-700">Username</span>
          <input autoFocus autoCapitalize="none" autoComplete="username" spellCheck={false} value={username}
            onChange={(e) => setUsername(e.target.value)} className={field} name="username" required />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-neutral-700">Password</span>
          <div className="relative">
            <input type={show ? "text" : "password"} autoComplete="current-password" value={password}
              onChange={(e) => setPassword(e.target.value)} className={`${field} pr-16`} name="password" required />
            <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-100">
              {show ? "Hide" : "Show"}
            </button>
          </div>
        </label>
        {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-md bg-brand py-2.5 text-base font-semibold text-white hover:opacity-90 disabled:opacity-50">
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <p className="text-center text-xs text-neutral-500">Forgot your password? Ask your administrator to reset it.</p>
      </form>
    </main>
  );
}

/** Only same-site paths ("/sales"), never "//other.site" or "/\\other.site" (open redirect). */
function safeNext(n: string | null): string {
  return n && /^\/(?![/\\])/.test(n) ? n : "/";
}
