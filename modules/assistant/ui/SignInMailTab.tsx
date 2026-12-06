"use client";
import type { OutboxDTO } from "@/modules/messaging/client";
import { formatDateTime, msg, useI18n } from "@/modules/platform/client";
import { Linkified } from "./MessagesScreen";

const KIND: Record<string, string> = { "auth:reset": msg("Password reset"), "auth:invite": msg("Invitation") };

/**
 * Platform operators: the sign-in emails (password resets, invitations to new owners). Without an
 * email provider they are recorded only, so their links can be opened from here to test the flow.
 */
export function SignInMailTab({ mail, emailLive }: { mail: OutboxDTO[]; emailLive: boolean }) {
  const { tr, locale } = useI18n();
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto max-w-3xl space-y-3 p-3 sm:p-6">
        <p className={`rounded-lg px-3 py-2 text-sm ${emailLive ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-950"}`}>
          {emailLive
            ? tr("Email is set up: these were sent. Their links are hidden here once sent.")
            : tr("Email is not set up (RESEND_API_KEY and EMAIL_FROM), so these were recorded here instead of sent. Open a link to test the flow; in real use only the person who owns the email gets it.")}
        </p>
        {mail.length === 0 && <p className="rounded-lg border border-neutral-200 bg-white px-3 py-8 text-center text-sm text-neutral-500">{tr("No sign-in emails yet.")}</p>}
        <ul className="space-y-3" data-testid="signin-mail">
          {mail.map((m) => (
            <li key={m.id} className="rounded-xl border border-neutral-200 bg-white p-4 text-sm" data-testid={`mail-${m.to}`}>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800">{tr(KIND[m.ref ?? ""] ?? "Email")}</span>
                <span className="min-w-0 break-all font-medium">{m.toName ? `${m.toName} <${m.to}>` : m.to}</span>
                <span className="ml-auto text-xs text-neutral-500">{formatDateTime(m.createdAt, locale)}</span>
              </div>
              {m.subject && <p className="mt-2 font-semibold">{m.subject}</p>}
              <p className="mt-1 whitespace-pre-wrap break-words text-neutral-700"><Linkified text={m.body} /></p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
