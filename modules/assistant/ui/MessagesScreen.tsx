"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RequirePermission, useSession } from "@/modules/identity/client";
import type { OutboxDTO } from "@/modules/messaging/client";
import { errorText, formatDay, msg, phoneKey, send, useI18n, useJson } from "@/modules/platform/client";
import type { MessagesBundle } from "../types";
import { RemindersTab } from "./RemindersTab";
import { SignInMailTab } from "./SignInMailTab";

type Tab = "chats" | "reminders" | "signin";

/**
 * Messages: every WhatsApp and email that went out or came in, as conversations per person, with
 * what the app did with each incoming one. The owner can try the WhatsApp assistant here without a
 * phone ("pretend this number wrote…"), set the payment reminders and send due ones now.
 * Platform operators also see the sign-in emails (reset links, invitations).
 */
export function MessagesScreen() {
  return (
    <RequirePermission permission="messages.view">
      <Messages />
    </RequirePermission>
  );
}

function Messages() {
  const { tr } = useI18n();
  const { me } = useSession();
  const sp = useSearchParams();
  const router = useRouter();
  const { data, error, reload } = useJson<MessagesBundle>("/api/messages");
  const tabs: [Tab, string][] = [["chats", msg("Conversations")], ["reminders", msg("Reminders")]];
  if (me?.isPlatformAdmin) tabs.push(["signin", msg("Sign-in emails")]);
  const tab: Tab = tabs.find(([k]) => k === sp.get("tab"))?.[0] ?? "chats";
  const go = (t: Tab) => router.replace(`/messages?tab=${t}`);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {data && <ChannelBanner channels={data.channels} />}
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-neutral-200 bg-white px-2 pt-1 text-sm sm:px-4">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => go(k)} data-testid={`msg-tab-${k}`}
            className={`shrink-0 border-b-2 px-3 py-2.5 sm:px-4 ${tab === k ? "border-brand font-semibold text-brand" : "border-transparent text-neutral-600 hover:text-neutral-900"}`}>
            {tr(label)}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="m-4 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{tr(error)}</p>}
      {!data ? (
        <div className="flex-1 animate-pulse bg-neutral-50" />
      ) : tab === "reminders" ? (
        <RemindersTab data={data} reload={reload} />
      ) : tab === "signin" ? (
        <SignInMailTab mail={data.platformMail ?? []} emailLive={data.channels.email} />
      ) : (
        <Conversations data={data} reload={reload} initialPhone={sp.get("phone")} />
      )}
    </div>
  );
}

/** Live or "recorded only", per channel: the owner must never think a reminder went out when it didn't. */
function ChannelBanner({ channels }: { channels: MessagesBundle["channels"] }) {
  const { tr } = useI18n();
  const live = channels.whatsapp && channels.email;
  const chip = (on: boolean, label: string) => (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${on ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${on ? "bg-emerald-600" : "bg-amber-600"}`} aria-hidden />
      {tr(label)}: {on ? tr("Live") : tr("Recorded only")}
    </span>
  );
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-4 py-2 text-xs ${live ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-950"}`} data-testid="channel-banner">
      {chip(channels.whatsapp, msg("WhatsApp"))}
      {chip(channels.email, msg("Email"))}
      <span className="min-w-0 basis-full sm:basis-auto">
        {live
          ? tr("Messages are really sent.")
          : tr("Messages that are not live are saved here but not sent, so everything can be tried safely.")}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- conversations

interface Bubble {
  key: string;
  dir: "in" | "out";
  at: string;
  body: string;
  subject?: string | null;
  outcome?: string | null;
  out?: OutboxDTO;
}
interface Thread {
  key: string;
  channel: "whatsapp" | "email";
  /** what to send from when trying the assistant (WhatsApp only) */
  phone: string | null;
  address: string;
  name: string;
  kind: "me" | "customer" | "reseller" | "other";
  bubbles: Bubble[];
  last: string;
}

/** "+91 90000 00011" from "919000000011" */
export function prettyPhone(p: string): string {
  const d = p.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return d.length > 10 ? `+${d}` : p;
}

function useThreads(data: MessagesBundle, myName: string): Thread[] {
  return useMemo(() => {
    const contacts = new Map(data.contacts.map((c) => [phoneKey(c.phone), c]));
    const mine = phoneKey(data.myPhone);
    const map = new Map<string, Thread>();
    const thread = (channel: "whatsapp" | "email", address: string, nameHint: string | null) => {
      const key = channel === "whatsapp" ? `w:${phoneKey(address) || address}` : `e:${address.toLowerCase()}`;
      let t = map.get(key);
      if (!t) {
        const pk = channel === "whatsapp" ? phoneKey(address) : "";
        const c = pk ? contacts.get(pk) : undefined;
        const isMe = !!pk && pk === mine;
        t = {
          key,
          channel,
          phone: channel === "whatsapp" ? address : null,
          address: channel === "whatsapp" ? prettyPhone(address) : address,
          name: isMe ? myName : (c?.name ?? nameHint ?? (channel === "whatsapp" ? prettyPhone(address) : address)),
          kind: isMe ? "me" : c ? (c.reseller ? "reseller" : "customer") : "other",
          bubbles: [],
          last: "",
        };
        map.set(key, t);
      }
      return t;
    };
    for (const m of data.inbox) thread(m.channel, m.from, m.fromName).bubbles.push({ key: `i${m.id}`, dir: "in", at: m.receivedAt, body: m.body, outcome: m.outcome });
    for (const m of data.outbox) thread(m.channel, m.to, m.toName).bubbles.push({ key: `o${m.id}`, dir: "out", at: m.createdAt, body: m.body, subject: m.subject, out: m });
    const list = [...map.values()];
    for (const t of list) {
      // same second: an incoming message comes before the reply to it
      t.bubbles.sort((a, b) => (a.at === b.at ? (a.dir === b.dir ? a.key.localeCompare(b.key) : a.dir === "in" ? -1 : 1) : a.at < b.at ? -1 : 1));
      t.last = t.bubbles[t.bubbles.length - 1]?.at ?? "";
    }
    return list.sort((a, b) => (a.last < b.last ? 1 : -1));
  }, [data, myName]);
}

function Conversations({ data, reload, initialPhone }: { data: MessagesBundle; reload: () => Promise<void>; initialPhone: string | null }) {
  const { tr } = useI18n();
  const { me, can } = useSession();
  const threads = useThreads(data, tr("You"));
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | "new" | null>(() => (initialPhone ? `w:${phoneKey(initialPhone)}` : null));
  const needle = q.trim().toLowerCase();
  const digits = needle.replace(/\D/g, "");
  const shown = threads.filter((t) => !needle || t.name.toLowerCase().includes(needle) || t.address.toLowerCase().includes(needle) || (digits.length >= 3 && t.address.replace(/\D/g, "").includes(digits)));
  const current = threads.find((t) => t.key === selected) ?? null;
  const canTry = can("messages.manage") && !!data.reminders && !me?.tenant.suspended;

  return (
    <div className="flex min-h-0 flex-1">
      {/* the list: always on wide screens, alone on a phone until a conversation is opened */}
      <section className={`min-h-0 w-full shrink-0 flex-col border-r border-neutral-200 bg-white md:flex md:w-80 lg:w-96 ${selected ? "hidden" : "flex"}`}>
        <div className="space-y-2 border-b border-neutral-200 p-3">
          {canTry && (
            <button type="button" onClick={() => setSelected("new")} data-testid="try-new"
              className={`flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold ${selected === "new" ? "bg-brand text-white" : "bg-orange-50 text-brand hover:bg-orange-100"}`}>
              <span aria-hidden>✎</span> {tr("Try the WhatsApp assistant")}
            </button>
          )}
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search name or number…")} aria-label={tr("Search name or number…")}
            className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm" data-testid="thread-search" />
        </div>
        <ul className="min-h-0 flex-1 overflow-auto" data-testid="threads">
          {shown.map((t) => (
            <li key={t.key}>
              <ThreadRow t={t} active={t.key === selected} onOpen={() => setSelected(t.key)} />
            </li>
          ))}
          {shown.length === 0 && (
            <li className="px-4 py-10 text-center text-sm text-neutral-500">{needle ? tr("No conversation matches.") : tr("No messages yet.")}</li>
          )}
        </ul>
      </section>
      <section className={`min-h-0 min-w-0 flex-1 flex-col bg-neutral-50 md:flex ${selected ? "flex" : "hidden"}`}>
        {selected === "new" ? (
          <TryNew data={data} onBack={() => setSelected(null)} onSent={async (phone) => { await reload(); setSelected(`w:${phoneKey(phone)}`); }} />
        ) : current ? (
          <ThreadView key={current.key} t={current} canTry={canTry && current.channel === "whatsapp"} whatsappLive={data.channels.whatsapp} onBack={() => setSelected(null)} reload={reload} />
        ) : selected ? (
          <EmptyPane onBack={() => setSelected(null)} text={tr("No messages with this number yet.")} />
        ) : (
          <EmptyPane text={canTry ? tr("Pick a conversation, or try the WhatsApp assistant.") : tr("Pick a conversation.")} />
        )}
      </section>
    </div>
  );
}

function EmptyPane({ text, onBack }: { text: string; onBack?: () => void }) {
  const { tr } = useI18n();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-neutral-500">
      <span aria-hidden className="text-4xl text-neutral-300">💬</span>
      <p>{text}</p>
      {onBack && <button type="button" onClick={onBack} className="text-brand underline md:hidden">{tr("Back")}</button>}
    </div>
  );
}

const KIND_LABEL = { me: msg("You"), customer: msg("Customer"), reseller: msg("Reseller"), other: msg("Not in your customers") } as const;

function Avatar({ name, kind }: { name: string; kind: Thread["kind"] }) {
  const tone = kind === "me" ? "bg-brand text-white" : kind === "other" ? "bg-neutral-200 text-neutral-600" : "bg-orange-100 text-orange-900";
  const letter = /[\p{L}\p{N}]/u.exec(name)?.[0]?.toUpperCase() ?? "?";
  return <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${tone}`}>{letter}</span>;
}

function ThreadRow({ t, active, onOpen }: { t: Thread; active: boolean; onOpen: () => void }) {
  const { tr, locale } = useI18n();
  const last = t.bubbles[t.bubbles.length - 1];
  const today = new Date().toDateString() === new Date(t.last).toDateString();
  const when = t.last ? (today ? new Date(t.last).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" }) : new Date(t.last).toLocaleDateString(locale, { day: "numeric", month: "short" })) : "";
  return (
    <button type="button" onClick={onOpen} aria-current={active ? "true" : undefined} data-testid={`thread-${t.address.replace(/\D/g, "") || t.address}`}
      className={`flex w-full items-start gap-3 border-b border-neutral-100 px-3 py-3 text-left ${active ? "bg-orange-50" : "hover:bg-neutral-50"}`}>
      <Avatar name={t.name} kind={t.kind} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate font-medium text-neutral-900">{t.name}</span>
          <span className="ml-auto shrink-0 text-xs text-neutral-500">{when}</span>
        </span>
        <span className="flex items-center gap-1.5 text-xs text-neutral-500">
          {t.channel === "email" && <span className="rounded bg-sky-50 px-1 text-sky-800">{tr("Email")}</span>}
          <span className="truncate">{t.name === t.address ? tr(KIND_LABEL[t.kind]) : t.address}</span>
        </span>
        {last && (
          <span className="mt-0.5 flex items-center gap-1 text-sm text-neutral-600">
            {last.dir === "out" && <span aria-hidden className="shrink-0 text-neutral-400">↩</span>}
            <span className="truncate">{last.subject ?? last.body.split("\n")[0]}</span>
          </span>
        )}
      </span>
    </button>
  );
}

function ThreadView({ t, canTry, whatsappLive, onBack, reload }: { t: Thread; canTry: boolean; whatsappLive: boolean; onBack: () => void; reload: () => Promise<void> }) {
  const { tr } = useI18n();
  const [text, setText] = useState("");
  return (
    <>
      <header className="flex items-center gap-3 border-b border-neutral-200 bg-white px-3 py-2.5">
        <button type="button" onClick={onBack} aria-label={tr("Back")} className="-ml-1 rounded p-1.5 text-lg leading-none text-neutral-600 hover:bg-neutral-100 md:hidden">←</button>
        <Avatar name={t.name} kind={t.kind} />
        <div className="min-w-0">
          <div className="truncate font-semibold" data-testid="thread-name">{t.name}</div>
          <div className="truncate text-xs text-neutral-500">{t.name === t.address ? tr(KIND_LABEL[t.kind]) : `${t.address} · ${tr(KIND_LABEL[t.kind])}`}</div>
        </div>
      </header>
      <BubbleList bubbles={t.bubbles} />
      {canTry && t.phone && <Composer from={t.phone} name={t.name} kind={t.kind} whatsappLive={whatsappLive} onSent={reload} text={text} setText={setText} />}
    </>
  );
}

function BubbleList({ bubbles }: { bubbles: Bubble[] }) {
  const { locale } = useI18n();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [bubbles.length]);
  const dayOf = (b: Bubble) => new Date(b.at).toLocaleDateString("en-CA");
  return (
    <div className="min-h-0 flex-1 space-y-2 overflow-auto px-3 py-4 sm:px-6" data-testid="bubbles">
      {bubbles.map((b, i) => {
        const day = dayOf(b);
        const sep = i === 0 || day !== dayOf(bubbles[i - 1]);
        return (
          <div key={b.key}>
            {sep && (
              <div className="my-3 flex justify-center">
                <span className="rounded-full bg-white px-3 py-0.5 text-xs text-neutral-500 shadow-sm">{formatDay(day, locale)}</span>
              </div>
            )}
            <BubbleView b={b} />
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

const STATUS: Record<OutboxDTO["status"], { label: string; cls: string; mark: string }> = {
  queued: { label: msg("Waiting to send"), cls: "text-neutral-500", mark: "◷" },
  skipped: { label: msg("Recorded only"), cls: "text-amber-800", mark: "○" },
  sent: { label: msg("Sent"), cls: "text-neutral-500", mark: "✓" },
  delivered: { label: msg("Delivered"), cls: "text-neutral-500", mark: "✓✓" },
  read: { label: msg("Read"), cls: "text-sky-700", mark: "✓✓" },
  failed: { label: msg("Failed"), cls: "text-red-700", mark: "!" },
};

function BubbleView({ b }: { b: Bubble }) {
  const { tr, locale } = useI18n();
  const time = new Date(b.at).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  if (b.dir === "in")
    return (
      <div className="flex flex-col items-start" data-testid="bubble-in">
        <div className="max-w-[85%] rounded-2xl rounded-tl-sm border border-neutral-200 bg-white px-3 py-2 text-sm shadow-sm sm:max-w-[70%]">
          <p className="whitespace-pre-wrap break-words">{b.body}</p>
          <p className="mt-1 text-right text-[11px] text-neutral-400">{time}</p>
        </div>
        {b.outcome && <p className="mt-1 max-w-[85%] pl-1 text-xs text-neutral-500 sm:max-w-[70%]">{tr("What the app did: {what}", { what: b.outcome })}</p>}
      </div>
    );
  const s = STATUS[b.out!.status];
  return (
    <div className="flex flex-col items-end" data-testid="bubble-out">
      <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-emerald-50 px-3 py-2 text-sm shadow-sm ring-1 ring-emerald-100 sm:max-w-[70%]">
        {b.subject && <p className="mb-1 font-semibold">{b.subject}</p>}
        <p className="whitespace-pre-wrap break-words"><Linkified text={b.body} /></p>
        <p className={`mt-1 flex items-center justify-end gap-1 text-[11px] ${s.cls}`} title={b.out!.error ?? undefined}>
          <span>{time}</span>
          <span aria-hidden>·</span>
          <span aria-hidden>{s.mark}</span>
          <span data-testid="bubble-status">{tr(s.label)}</span>
        </p>
      </div>
      {b.out!.status === "failed" && b.out!.error && <p className="mt-1 max-w-[85%] pr-1 text-right text-xs text-red-700 sm:max-w-[70%]">{tr(b.out!.error)}</p>}
      {b.out!.status === "skipped" && b.out!.error && <p className="mt-1 max-w-[85%] pr-1 text-right text-xs text-neutral-500 sm:max-w-[70%]">{tr(b.out!.error)}</p>}
    </div>
  );
}

/** Text with this app's own links clickable (sign-in links in recorded emails). */
export function Linkified({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 && /^https?:\/\//.test(p) && sameSite(p) ? (
          <a key={i} href={p} className="break-all text-brand underline" data-testid="mail-link">{p}</a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}
const sameSite = (url: string) => {
  try {
    return typeof window !== "undefined" && new URL(url).host === window.location.host;
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------- trying the assistant

const EXAMPLES: { label: string; text: string; who: "me" | "customer" }[] = [
  { label: msg("A bill, the way you write it"), text: "Ramesh\n10 doz Rosewater 84*10=840", who: "me" },
  { label: msg("Paid in full"), text: "received payment from Ramesh", who: "me" },
  { label: msg("Paid in part"), text: "received 1500 from Ramesh", who: "me" },
  { label: msg("A day they told you they will pay"), text: "Ramesh will pay tuesday", who: "me" },
  { label: msg("Who owes money, with how reliably they pay"), text: "dues", who: "me" },
  { label: msg("Stock now"), text: "stock", who: "me" },
  { label: msg("Sales and profit"), text: "profit", who: "me" },
  { label: msg("Save or drop what it read back"), text: "YES", who: "me" },
  { label: msg("A customer promises a day"), text: "Ok anna tuesday", who: "customer" },
  { label: msg("A customer says they paid"), text: "sent on gpay", who: "customer" },
];

function Help({ who, onPick }: { who: "me" | "customer" | "any"; onPick: (text: string) => void }) {
  const { tr } = useI18n();
  const list = EXAMPLES.filter((e) => who === "any" || e.who === who);
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-3 text-sm" data-testid="assistant-help">
      <p className="mb-2 font-semibold">{tr("What the assistant understands")}</p>
      <ul className="space-y-1.5">
        {list.map((e) => (
          <li key={e.label} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-neutral-600">{tr(e.label)}:</span>
            <button type="button" onClick={() => onPick(e.text)} title={tr("Use this example")}
              className="whitespace-pre-wrap rounded bg-neutral-100 px-1.5 py-0.5 text-left font-mono text-xs text-neutral-800 hover:bg-orange-100">{e.text}</button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-neutral-500">{tr("Anything that changes bills, money or stock is read back first, and saved only after YES.")}</p>
    </div>
  );
}

interface ComposerProps {
  from: string;
  name: string;
  kind: Thread["kind"];
  whatsappLive: boolean;
  onSent: (from: string) => Promise<void>;
  text: string;
  setText: (t: string) => void;
  /** the examples are already on screen (new test conversation) */
  examplesShown?: boolean;
}

function Composer({ from, name, kind, whatsappLive, onSent, text, setText, examplesShown = false }: ComposerProps) {
  const { tr } = useI18n();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await send("/api/messages/simulate", "POST", { from, body: text }, `Try message from ${from}`);
      setText("");
      await onSent(from);
    } catch (x) {
      setErr(tr(errorText(x)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="border-t border-neutral-200 bg-white p-3" data-testid="composer">
      {help && <div className="mb-2"><Help who={kind === "me" ? "me" : kind === "other" ? "any" : "customer"} onPick={(t) => { setText(t); setHelp(false); area.current?.focus(); }} /></div>}
      <div className="mb-1.5 flex items-center gap-2 text-xs text-neutral-600">
        <span className="min-w-0 flex-1">{kind === "me" ? tr("Try it: write as you would on WhatsApp") : tr("Try it: write as {name} would on WhatsApp", { name })}</span>
        {!examplesShown && (
          <button type="button" onClick={() => setHelp((v) => !v)} aria-expanded={help} className="shrink-0 rounded px-1.5 py-0.5 text-brand hover:bg-orange-50">{help ? tr("Hide examples") : tr("What can I write?")}</button>
        )}
      </div>
      <div className="flex items-end gap-2">
        <textarea ref={area} value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(5, Math.max(2, text.split("\n").length))}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit(); }}
          placeholder={tr("Type a message…")} aria-label={tr("Message")} name="body" data-testid="composer-text"
          className="min-w-0 flex-1 resize-none rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-orange-200" />
        <button type="submit" disabled={busy || !text.trim()} data-testid="composer-send"
          className="h-10 shrink-0 rounded-lg bg-brand px-4 text-sm font-semibold text-white disabled:opacity-40">{busy ? tr("Sending…") : tr("Send")}</button>
      </div>
      <p className="mt-1.5 text-xs text-neutral-500">
        {whatsappLive ? tr("The assistant's answer is really sent to this number on WhatsApp.") : tr("Nothing goes out: the assistant's answer is recorded here.")}
      </p>
      {err && <p role="alert" className="mt-2 rounded bg-red-50 px-2 py-1.5 text-sm text-red-700">{err}</p>}
    </form>
  );
}

/** A new test conversation: choose who is writing (me, a customer, any number), then write. */
function TryNew({ data, onBack, onSent }: { data: MessagesBundle; onBack: () => void; onSent: (phone: string) => Promise<void> }) {
  const { tr } = useI18n();
  const { me } = useSession();
  const [who, setWho] = useState<"me" | "customer" | "other">(data.myPhone ? "me" : "customer");
  const [customer, setCustomer] = useState(data.contacts[0]?.phone ?? "");
  const [other, setOther] = useState("");
  const [text, setText] = useState("");
  const from = who === "me" ? (data.myPhone ?? "") : who === "customer" ? customer : other;
  const name = who === "me" ? tr("You") : who === "customer" ? (data.contacts.find((c) => c.phone === customer)?.name ?? "") : prettyPhone(other || "?");
  const option = (k: typeof who, label: ReactNode, disabled = false) => (
    <label className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${who === k ? "border-brand bg-orange-50" : "border-neutral-200 bg-white"} ${disabled ? "cursor-not-allowed opacity-50" : ""}`}>
      <input type="radio" className="accent-brand" name="from" checked={who === k} disabled={disabled} onChange={() => setWho(k)} data-testid={`try-from-${k}`} />
      {label}
    </label>
  );
  return (
    <>
      <header className="flex items-center gap-3 border-b border-neutral-200 bg-white px-3 py-2.5">
        <button type="button" onClick={onBack} aria-label={tr("Back")} className="-ml-1 rounded p-1.5 text-lg leading-none text-neutral-600 hover:bg-neutral-100 md:hidden">←</button>
        <div className="min-w-0">
          <div className="truncate font-semibold">{tr("Try the WhatsApp assistant")}</div>
          <div className="truncate text-xs text-neutral-500">{tr("Pretend a message came in, and see what the app answers")}</div>
        </div>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-auto p-3 sm:p-6">
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold">{tr("Who is writing?")}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {option("me", <span className="min-w-0"><span className="block font-medium">{tr("Me")}</span><span className="block truncate text-xs text-neutral-500">{data.myPhone ? prettyPhone(data.myPhone) : tr("No mobile number on your user")}</span></span>, !data.myPhone)}
            {option("customer", <span className="min-w-0"><span className="block font-medium">{tr("A customer")}</span><span className="block truncate text-xs text-neutral-500">{tr("{n} with a mobile number", { n: data.contacts.length })}</span></span>, !data.contacts.length)}
            {option("other", <span className="min-w-0"><span className="block font-medium">{tr("Another number")}</span><span className="block truncate text-xs text-neutral-500">{tr("Someone unknown")}</span></span>)}
          </div>
          {who === "customer" && (
            <select value={customer} onChange={(e) => setCustomer(e.target.value)} aria-label={tr("Customer")} data-testid="try-customer"
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm sm:max-w-md">
              {data.contacts.map((c) => <option key={c.phone} value={c.phone}>{c.name} ({prettyPhone(c.phone)})</option>)}
            </select>
          )}
          {who === "other" && (
            <input value={other} onChange={(e) => setOther(e.target.value)} inputMode="tel" placeholder="+91 98xxx xxxxx" aria-label={tr("Mobile number")} data-testid="try-other"
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm sm:max-w-md" />
          )}
          {!data.myPhone && (
            <p className="text-xs text-neutral-500">{me?.permissions.includes("users.manage") ? tr("To try owner commands, add your mobile number on the Users screen.") : tr("To try owner commands, ask an administrator to add your mobile number.")}</p>
          )}
        </fieldset>
        <Help who={who === "me" ? "me" : who === "customer" ? "customer" : "any"} onPick={setText} />
      </div>
      {from.replace(/\D/g, "").length >= 10 ? (
        <Composer from={from} name={name} kind={who === "me" ? "me" : who === "customer" ? "customer" : "other"} whatsappLive={data.channels.whatsapp} onSent={onSent} text={text} setText={setText} examplesShown />
      ) : (
        <p className="border-t border-neutral-200 bg-white p-3 text-sm text-neutral-500">{tr("Enter a mobile number (10 digits or more) to write from it.")}</p>
      )}
    </>
  );
}
