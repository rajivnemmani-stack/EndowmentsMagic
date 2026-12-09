"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "@/modules/platform/client";
import { useSession } from "./session";

const field = "w-full rounded-md border border-neutral-300 px-3 py-2.5 text-base focus:border-brand focus:outline-none focus:ring-2 focus:ring-orange-200";

function Card({ title, lead, children, testId }: { title: string; lead?: ReactNode; children: ReactNode; testId: string }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-orange-900 to-orange-600 p-4">
      <div className="w-full max-w-sm space-y-5 rounded-xl bg-white p-7 shadow-2xl" data-testid={testId}>
        <div>
          <h1 className="text-xl font-semibold">{title}</h1>
          {lead && <p className="mt-1 text-sm text-neutral-500">{lead}</p>}
        </div>
        {children}
      </div>
    </main>
  );
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.message ?? "Something went wrong. Try again.");
  return json as T;
}

/** Forgot password: always the same answer, whether or not the email has an account. */
export function ForgotScreen() {
  const { tr } = useI18n();
  const [email, setEmail] = useState("");
  // after sending: "sent" = a link may be on its way; "no_email" = this app can't send email at all
  const [sent, setSent] = useState<null | "sent" | "no_email">(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await post<{ email?: boolean }>("/api/auth/forgot", { email });
      setSent(r.email === false ? "no_email" : "sent");
    } catch (x) {
      setErr(tr(x instanceof Error ? x.message : String(x)));
    } finally {
      setBusy(false);
    }
  }
  if (sent === "no_email")
    return (
      <Card title={tr("No email was sent")} testId="forgot-sent">
        <p className="text-sm text-neutral-700">{tr("This app can't send emails yet, so no link went to {email}.", { email })}</p>
        <p className="text-sm text-neutral-700">{tr("Ask your administrator to set a new password for you (Setup → Users). They can tell it to you on the phone, and you choose your own when you sign in.")}</p>
        <Link href="/login" className="block text-center text-sm font-semibold text-brand hover:underline">{tr("Back to sign in")}</Link>
      </Card>
    );
  if (sent)
    return (
      <Card title={tr("Check your email")} testId="forgot-sent">
        <p className="text-sm text-neutral-700">{tr("If an account has the email {email}, a link to choose a new password is on its way. It works once, for one hour.", { email })}</p>
        <p className="text-sm text-neutral-500">{tr("Nothing came? Check the spam folder, or ask your administrator to set a temporary password.")}</p>
        <Link href="/login" className="block text-center text-sm font-semibold text-brand hover:underline">{tr("Back to sign in")}</Link>
      </Card>
    );
  return (
    <Card title={tr("Forgot password")} lead={tr("Enter the email on your account and we'll send you a link to choose a new password.")} testId="forgot-form">
      <form onSubmit={submit} className="space-y-5">
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-neutral-700">{tr("Email")}</span>
          <input type="email" required autoFocus autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} className={field} name="email" />
        </label>
        {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-md bg-brand py-2.5 text-base font-semibold text-white hover:opacity-90 disabled:opacity-50">
          {busy ? tr("Sending…") : tr("Send the link")}
        </button>
        <Link href="/login" className="block text-center text-sm text-neutral-600 hover:underline">{tr("Back to sign in")}</Link>
      </form>
    </Card>
  );
}

/** Choose a password through a one-time link: "reset" (forgot password) or "invite" (new account). */
export function LinkPasswordScreen({ purpose }: { purpose: "reset" | "invite" }) {
  const { tr } = useI18n();
  const router = useRouter();
  const { refresh } = useSession();
  const token = useSearchParams().get("token") ?? "";
  const [account, setAccount] = useState<{ username: string; displayName: string } | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    post<{ account: { username: string; displayName: string } }>("/api/auth/link", { token, purpose })
      .then((r) => live && setAccount(r.account))
      .catch((x: Error) => live && setBad(x.message));
    return () => {
      live = false;
    };
  }, [token, purpose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pw !== pw2) return setErr(tr("The two passwords are not the same"));
    setBusy(true);
    setErr(null);
    try {
      await post("/api/auth/link/password", { token, purpose, password: pw });
      await refresh();
      router.replace("/");
    } catch (x) {
      setErr(tr(x instanceof Error ? x.message : String(x)));
      setBusy(false);
    }
  }

  const title = purpose === "reset" ? tr("Choose a new password") : tr("Welcome! Choose your password");
  if (bad)
    return (
      <Card title={title} testId="link-bad">
        <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{tr(bad)}</p>
        <Link href={purpose === "reset" ? "/forgot" : "/login"} className="block text-center text-sm font-semibold text-brand hover:underline">
          {purpose === "reset" ? tr("Ask for a new link") : tr("Back to sign in")}
        </Link>
      </Card>
    );
  if (!account) return <Card title={title} testId="link-loading"><div className="h-32 animate-pulse rounded bg-neutral-100" /></Card>;
  return (
    <Card title={title} testId="link-form"
      lead={tr("For {name}. You will sign in with the username {username}.", { name: account.displayName, username: account.username })}>
      <form onSubmit={submit} className="space-y-5">
        {/* lets password managers save the new password under the right account */}
        <input type="text" name="username" autoComplete="username" value={account.username} readOnly hidden />
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-neutral-700">{tr("New password")}</span>
          <div className="relative">
            <input type={show ? "text" : "password"} required minLength={8} autoFocus autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className={`${field} pr-16`} name="password" />
            <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-100">
              {show ? tr("Hide") : tr("Show")}
            </button>
          </div>
          <span className="mt-1 block text-xs text-neutral-500">{tr("at least 8 characters")}</span>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-neutral-700">{tr("Type it again")}</span>
          <input type={show ? "text" : "password"} required autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} className={field} name="password2" />
        </label>
        {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-md bg-brand py-2.5 text-base font-semibold text-white hover:opacity-90 disabled:opacity-50" data-testid="link-save">
          {busy ? tr("Saving…") : tr("Save and sign in")}
        </button>
      </form>
    </Card>
  );
}
