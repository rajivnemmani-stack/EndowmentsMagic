import "server-only";
import { and, eq } from "drizzle-orm";
import { ApiError, type Executor, nextDocNo, type Tx } from "@/modules/platform";
import { type EventContext as Who, isDay, r2, todayIST } from "@/modules/platform/client";
import { accounts, periodLocks, voucherLines, vouchers } from "./schema";
import type { VoucherType } from "./types";

/**
 * Double-entry engine (docs/finance-accounts.md).
 *  - post(): one balanced voucher; refuses unbalanced, empty, future or locked-period entries
 *  - reverse(): the only way to undo (originals are never edited or deleted)
 */

const PREFIX: Record<VoucherType, string> = { receipt: "RV", payment: "PV", contra: "CV", journal: "JV", sales: "SV", purchase: "PU" };

export interface PostLine {
  accountId?: number;
  /** system role of the account (alternative to accountId) */
  key?: string;
  debit?: number;
  credit?: number;
  supplierId?: number | null;
  clientId?: number | null;
  note?: string | null;
}
interface PostInput {
  type: VoucherType;
  date: string;
  narration: string;
  source?: string;
  sourceRef?: string | null;
  partyName?: string | null;
  partyPan?: string | null;
  instrumentRef?: string | null;
  lines: PostLine[];
}

export async function accountMap(db: Executor, orgId: number) {
  const rows = await db.select().from(accounts).where(eq(accounts.orgId, orgId));
  return { byId: new Map(rows.map((a) => [a.id, a])), byKey: new Map(rows.filter((a) => a.systemKey).map((a) => [a.systemKey!, a])) };
}

export async function lockedUpTo(db: Executor, orgId: number): Promise<string | null> {
  const [l] = await db.select().from(periodLocks).where(eq(periodLocks.orgId, orgId));
  return l?.lockedUpTo ?? null;
}

/** Post one voucher. `system` = automatic posting (allowed into locked periods only when backfilling). */
export async function post(tx: Tx, a: Who, input: PostInput, opts: { ignoreLock?: boolean } = {}): Promise<{ id: number; voucherNo: string }> {
  if (!isDay(input.date)) throw new ApiError(422, "bad_date", "Pick a date");
  if (input.date > todayIST()) throw new ApiError(422, "future", "The date can't be in the future");
  if (!opts.ignoreLock) {
    const lock = await lockedUpTo(tx, a.orgId);
    if (lock && input.date <= lock) throw new ApiError(409, "locked", `The books are locked up to ${lock}. Ask the EO to unlock that period first.`);
  }
  const { byId, byKey } = await accountMap(tx, a.orgId);
  const lines = input.lines
    .map((l) => {
      const acc = l.accountId ? byId.get(l.accountId) : l.key ? byKey.get(l.key) : undefined;
      if (!acc) throw new ApiError(422, "bad_account", `Unknown account ${l.accountId ?? l.key}`);
      if (!acc.active) throw new ApiError(422, "inactive_account", `${acc.name} is not in use`);
      const d = r2(l.debit ?? 0);
      const c = r2(l.credit ?? 0);
      if (d < 0 || c < 0) throw new ApiError(422, "negative", "Amounts must be positive");
      // a line with both sides nets to one side
      return { acc, debit: d > c ? r2(d - c) : 0, credit: c > d ? r2(c - d) : 0, supplierId: l.supplierId ?? null, clientId: l.clientId ?? null, note: l.note ?? null };
    })
    .filter((l) => l.debit > 0 || l.credit > 0);
  const dr = r2(lines.reduce((s, l) => s + l.debit, 0));
  const cr = r2(lines.reduce((s, l) => s + l.credit, 0));
  if (!lines.length || dr === 0) throw new ApiError(422, "empty", "Enter an amount");
  if (dr !== cr) throw new ApiError(422, "unbalanced", `Debits (₹${dr}) and credits (₹${cr}) must be equal`);
  const voucherNo = await nextDocNo(tx, a.orgId, PREFIX[input.type], input.date);
  const [v] = await tx
    .insert(vouchers)
    .values({
      orgId: a.orgId,
      voucherNo,
      type: input.type,
      voucherDate: input.date,
      narration: input.narration.trim() || "-",
      source: input.source ?? "manual",
      sourceRef: input.sourceRef ?? null,
      partyName: input.partyName ?? null,
      partyPan: input.partyPan ?? null,
      instrumentRef: input.instrumentRef ?? null,
      createdBy: a.username,
    })
    .returning();
  await tx.insert(voucherLines).values(lines.map((l) => ({ voucherId: v.id, accountId: l.acc.id, debit: String(l.debit), credit: String(l.credit), supplierId: l.supplierId, clientId: l.clientId, note: l.note })));
  return { id: v.id, voucherNo };
}

/** Reverse a voucher with a mirror entry (dated `date`, default: the original date if open, else today). */
export async function reverse(tx: Tx, a: Who, voucherId: number, reason: string, opts: { date?: string; ignoreLock?: boolean } = {}) {
  const [v] = await tx.select().from(vouchers).where(and(eq(vouchers.id, voucherId), eq(vouchers.orgId, a.orgId)));
  if (!v) throw new ApiError(404, "not_found", "Voucher not found");
  if (v.reversedById) throw new ApiError(409, "reversed", "This voucher is already reversed");
  if (v.reversesId) throw new ApiError(409, "is_reversal", "A reversal can't be reversed — post a new entry instead");
  const lock = await lockedUpTo(tx, a.orgId);
  const date = opts.date ?? (lock && v.voucherDate <= lock ? todayIST() : v.voucherDate);
  const lines = await tx.select().from(voucherLines).where(eq(voucherLines.voucherId, v.id));
  const r = await post(
    tx,
    a,
    {
      type: v.type,
      date,
      narration: `Reversal of ${v.voucherNo}: ${reason}`,
      source: v.source,
      sourceRef: v.sourceRef,
      partyName: v.partyName,
      lines: lines.map((l) => ({ accountId: l.accountId, debit: Number(l.credit), credit: Number(l.debit), supplierId: l.supplierId, clientId: l.clientId, note: l.note })),
    },
    { ignoreLock: opts.ignoreLock },
  );
  await tx.update(vouchers).set({ reversesId: v.id }).where(eq(vouchers.id, r.id));
  await tx.update(vouchers).set({ reversedById: r.id }).where(eq(vouchers.id, v.id));
  return r;
}
