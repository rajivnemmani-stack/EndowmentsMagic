/**
 * Bill and reminder text the way a trader writes it on WhatsApp:
 *   10 doz Rosewater 84*10=840
 *   Total 2520 rs
 *   3000 + 2520 = 5520 rs
 *   Please make payment
 * Pure functions (client-safe): the screens, the assistant and the reminders share them.
 */
const n = (v: number) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));
const rs = (v: number) => `${Math.round(v * 100) / 100} rs`;

/** "10 doz Rosewater 84*10=840" */
export function billLine(name: string, qty: number, unit: string, rate: number): string {
  return `${n(qty)} ${unit} ${name} ${n(rate)}*${n(qty)}=${n(Math.round(qty * rate * 100) / 100)}`;
}

/** A bill to send to the customer, with what they owed before it. */
export function billMessage(
  b: { lines: { name: string; qty: number; unit: string; rate: number }[]; total: number; docNo?: string; /** paid out of money they gave ahead */ fromAdvance?: number; /** what is still left of it */ advanceLeft?: number },
  earlierBalances: number[] = [],
): string {
  const out = [...b.lines.map((l) => billLine(l.name, l.qty, l.unit, l.rate)), "", `Total ${rs(b.total)}`];
  const adv = b.fromAdvance ?? 0;
  const due = Math.round((b.total - adv) * 100) / 100;
  if (adv > 0) out.push(`Paid from your advance ${rs(adv)}`, ...(due > 0 ? [`To pay ${rs(due)}`] : []));
  // what they owe in all: earlier bills plus this one (left out when nothing of it is owed)
  const parts = due > 0 ? [...earlierBalances, due] : earlierBalances;
  if (parts.length > 1) out.push("", `${parts.map(n).join(" + ")} = ${rs(parts.reduce((s, v) => s + v, 0))}`);
  else if (earlierBalances.length) out.push("", `Earlier balance ${rs(parts[0])}`);
  if (b.docNo) out.push(`(${b.docNo})`);
  const owed = due + earlierBalances.reduce((s, v) => s + v, 0);
  if (owed > 0) out.push("", "Please make payment");
  else out.push("", ...((b.advanceLeft ?? 0) > 0 ? [`Advance left for your next bill ${rs(b.advanceLeft!)}`] : []), "Nothing to pay. Thank you!");
  return out.join("\n");
}

/** A reminder listing every open bill and the total. */
export function reminderMessage(name: string, open: { billNo: string; billDate: string; balance: number; old?: boolean }[], promisedToday = false): string {
  const total = open.reduce((s, o) => s + o.balance, 0);
  const lines = open.map((o) => (o.old ? `Old balance: ${rs(o.balance)}` : `${o.billNo} (${o.billDate}): ${rs(o.balance)}`));
  const sum = open.length > 1 ? [`${open.map((o) => n(o.balance)).join(" + ")} = ${rs(total)}`] : [`Total ${rs(total)}`];
  return [`Namaste ${name},`, ...(promisedToday ? ["As you said, today is the day for payment.", ""] : []), ...lines, "", ...sum, "", "Please make payment"].join("\n");
}
