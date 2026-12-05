import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { listVouchers } from "@/modules/finance";
import { formatRupees, rupeesInWords } from "@/modules/platform/client";
import { currentActor } from "@/modules/identity";
import { getOrg } from "@/modules/platform";
import { VoucherPrintButton } from "@/modules/finance/client";

const TITLE: Record<string, string> = { receipt: "Receipt", payment: "Payment voucher", contra: "Contra voucher", journal: "Journal voucher", sales: "Sales voucher", purchase: "Purchase voucher" };
const rs = formatRupees;

async function Voucher({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const me = await currentActor();
  if (!me) redirect(`/login?next=/accounts/voucher/${id}`);
  if (!me.permissions.has("accounts.view")) return <p className="p-8 text-center">Your role can’t see the accounts.</p>;
  const [v] = await listVouchers(me.orgId, { from: "", to: "", id: Number(id) || -1 });
  if (!v) notFound();
  const org = await getOrg(me.orgId);
  const donation = v.type === "receipt" && v.lines.some((l) => l.code === "4301");
  const counter = v.type === "receipt" ? v.lines.filter((l) => l.credit) : v.lines.filter((l) => l.debit);
  return (
    <div className="mx-auto max-w-[190mm] bg-white p-8 text-sm print:p-0">
      <VoucherPrintButton />
      <div className="border-2 border-neutral-800 p-6">
        <div className="text-center">
          <div className="text-xl font-bold">{org.name}</div>
          {org.nameLocal && <div>{org.nameLocal}</div>}
          <div className="mt-2 inline-block border-y border-neutral-800 px-6 py-0.5 text-base font-semibold uppercase tracking-wider">{donation ? "Donation receipt" : TITLE[v.type]}</div>
        </div>
        <div className="mt-4 flex justify-between">
          <div>No. <b className="font-mono">{v.voucherNo}</b></div>
          <div>Date <b>{new Date(`${v.date}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</b></div>
        </div>
        {v.reversedById && <p className="mt-2 border border-red-700 p-1 text-center font-semibold text-red-700">CANCELLED</p>}
        {v.type === "receipt" || v.type === "payment" ? (
          <div className="mt-4 space-y-2 leading-7">
            <p>
              {v.type === "receipt" ? "Received with thanks from" : "Paid to"} <b className="border-b border-dotted border-neutral-600 px-1">{v.partyName ?? "—"}</b>
              {v.partyPan && <> (PAN <b className="font-mono">{v.partyPan}</b>)</>}
            </p>
            <p>the sum of <b>{rupeesInWords(v.total)}</b></p>
            <p>towards <b>{counter.map((l) => l.account).join(", ")}</b> — {v.narration}</p>
            {v.instrumentRef && <p>by <b>{v.instrumentRef}</b></p>}
          </div>
        ) : (
          <>
            <p className="mt-4">{v.narration}</p>
            <table className="mt-3 w-full border-collapse">
              <thead><tr className="border-y border-neutral-800 text-left"><th className="py-1">Account</th><th className="py-1 text-right">Debit</th><th className="py-1 text-right">Credit</th></tr></thead>
              <tbody>
                {v.lines.map((l, i) => (
                  <tr key={i} className="border-b border-neutral-200"><td className="py-1">{l.code} {l.account}{l.supplier && ` — ${l.supplier}`}</td><td className="py-1 text-right">{l.debit ? rs(l.debit) : ""}</td><td className="py-1 text-right">{l.credit ? rs(l.credit) : ""}</td></tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <div className="mt-4 inline-block border-2 border-neutral-800 px-4 py-1 text-lg font-bold">{rs(v.total)}</div>
        {donation && <p className="mt-3 text-xs">Donations to this institution may be eligible for deduction under section 80G of the Income-tax Act, subject to the institution’s registration (see the registration number issued to it).</p>}
        <div className="mt-12 flex justify-between text-xs">
          <span>Entered by {v.createdBy}</span>
          <span className="border-t border-neutral-800 px-8 pt-1">{v.type === "receipt" ? "Receiver’s signature" : "Authorised signatory"}</span>
        </div>
      </div>
    </div>
  );
}

export default function VoucherPage({ params }: PageProps<"/accounts/voucher/[id]">) {
  return (
    <Suspense fallback={<p className="p-8 text-center">Loading…</p>}>
      <Voucher params={params} />
    </Suspense>
  );
}
