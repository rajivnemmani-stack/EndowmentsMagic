import "server-only";
import { customerRows, listBills, tradeSummary } from "@/modules/billing";
import { type PeriodRange, q3, r2, todayIST } from "@/modules/platform/client";
import type { ReportDef, ReportRow } from "./reports";

/**
 * Reports for a business that buys goods and sells them on credit: what was sold, to whom, the
 * profit, and who owes. Built on the bills and dues (billing), never on a temple's counter sales.
 */

const money = (n: number) => r2(n);
/** "14 Dec 2026", the way every report writes a day (the screen shows the month in the chosen language) */
const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const add = (rows: ReportRow[], key: string) => r2(rows.reduce((s, r) => s + (typeof r[key] === "number" ? (r[key] as number) : 0), 0));
const posted = async (orgId: number, p: PeriodRange) => (await listBills(orgId, { from: p.from, to: p.to })).filter((b) => b.status === "posted");

export const TRADE_REPORTS: ReportDef[] = [
  {
    key: "trade-profit",
    group: "Sales & profit",
    title: "Profit",
    description: "Sales, what the goods cost you, other expenses and the profit, with money received and still to come.",
    permission: "billing.view",
    kinds: ["trade"],
    async run(me, p) {
      const s = await tradeSummary(me.orgId, p.from, p.to, todayIST());
      const rows: ReportRow[] = [
        { line: "Sales", amount: money(s.sales) },
        { line: "Cost of the goods sold", amount: money(-s.costOfGoods) },
        { line: "Gross profit", amount: money(s.grossProfit) },
        { line: "Other expenses", amount: money(-s.expenses) },
        { line: "Profit", amount: money(s.profit) },
        { line: "Money received in the period", amount: money(s.received) },
        { line: "Still to receive today", amount: money(s.toReceive) },
        { line: "of which late", amount: money(s.overdue) },
        { line: "Stock on hand, at cost", amount: money(s.stockValue) },
      ];
      return {
        columns: [
          { key: "line", label: "", kind: "text" },
          { key: "amount", label: "Amount (₹)", kind: "money" },
        ],
        rows,
      };
    },
  },
  {
    key: "trade-sales-by-customer",
    group: "Sales & profit",
    title: "Sales by customer",
    description: "Bills and their value per customer in the period, what each owes today and how reliably they pay.",
    permission: "billing.view",
    kinds: ["trade"],
    async run(me, p) {
      const [bills, customers] = await Promise.all([posted(me.orgId, p), customerRows(me.orgId, todayIST())]);
      const by = new Map<number, { name: string; bills: number; value: number }>();
      for (const b of bills) {
        const e = by.get(b.clientId) ?? { name: b.clientName, bills: 0, value: 0 };
        e.bills++;
        e.value += b.total;
        by.set(b.clientId, e);
      }
      const total = [...by.values()].reduce((s, e) => s + e.value, 0);
      const rows: ReportRow[] = [...by.entries()]
        .sort((a, b) => b[1].value - a[1].value)
        .map(([id, e]) => {
          const c = customers.find((x) => x.id === id);
          return { customer: e.name, bills: e.bills, value: money(e.value), share: total ? q3((e.value / total) * 100) : null, owes: money(c?.balance ?? 0), grade: c && c.credit.grade !== "new" ? c.credit.grade : "" };
        });
      return {
        columns: [
          { key: "customer", label: "Customer", kind: "text" },
          { key: "bills", label: "Bills", kind: "qty" },
          { key: "value", label: "Value (₹)", kind: "money" },
          { key: "share", label: "Share of sales", kind: "pct" },
          { key: "owes", label: "Owes today (₹)", kind: "money" },
          { key: "grade", label: "Grade", kind: "text" },
        ],
        rows,
        totals: { customer: "Total", bills: rows.reduce((s, r) => s + Number(r.bills), 0), value: add(rows, "value"), share: total ? 100 : null, owes: add(rows, "owes") },
      };
    },
  },
  {
    key: "trade-sales-by-product",
    group: "Sales & profit",
    title: "Sales by product",
    description: "Quantity and value sold per product on bills in the period, with the average price.",
    permission: "billing.view",
    kinds: ["trade"],
    async run(me, p) {
      const bills = await posted(me.orgId, p);
      const by = new Map<number, { name: string; unit: string; qty: number; value: number }>();
      for (const l of bills.flatMap((b) => b.lines)) {
        const e = by.get(l.itemId) ?? { name: l.name, unit: l.unit, qty: 0, value: 0 };
        e.qty += l.qty;
        e.value += l.amount;
        by.set(l.itemId, e);
      }
      const total = [...by.values()].reduce((s, e) => s + e.value, 0);
      const rows: ReportRow[] = [...by.values()]
        .sort((a, b) => b.value - a.value)
        .map((e) => ({ product: e.name, unit: e.unit, qty: q3(e.qty), avg: e.qty ? money(e.value / e.qty) : null, value: money(e.value), share: total ? q3((e.value / total) * 100) : null }));
      return {
        columns: [
          { key: "product", label: "Product", kind: "text" },
          { key: "unit", label: "Unit", kind: "text" },
          { key: "qty", label: "Quantity sold", kind: "qty" },
          { key: "avg", label: "Average price (₹)", kind: "money" },
          { key: "value", label: "Value (₹)", kind: "money" },
          { key: "share", label: "Share of sales", kind: "pct" },
        ],
        rows,
        totals: { product: "Total", value: money(total), share: total ? 100 : null },
      };
    },
  },
  {
    key: "trade-dues",
    group: "Money owed",
    title: "Who owes me",
    description: "Every customer who owes money today: how much, how much is late, any promised day and their grade.",
    permission: "billing.view",
    kinds: ["trade"],
    async run(me) {
      const customers = (await customerRows(me.orgId, todayIST())).filter((c) => c.balance > 0).sort((a, b) => b.overdue - a.overdue || b.balance - a.balance);
      const rows: ReportRow[] = customers.map((c) => ({
        customer: c.name,
        phone: c.phone ?? "",
        owes: money(c.balance),
        late: money(c.overdue),
        bills: c.openBills,
        promised: c.promisedOn ? day(c.promisedOn) : "",
        grade: c.credit.grade === "new" ? "" : c.credit.grade,
      }));
      return {
        columns: [
          { key: "customer", label: "Customer", kind: "text" },
          { key: "phone", label: "Mobile", kind: "text" },
          { key: "owes", label: "Owes (₹)", kind: "money" },
          { key: "late", label: "Late (₹)", kind: "money" },
          { key: "bills", label: "Unpaid bills", kind: "qty" },
          { key: "promised", label: "Promised day", kind: "text" },
          { key: "grade", label: "Grade", kind: "text" },
        ],
        rows,
        totals: { customer: "Total", owes: add(rows, "owes"), late: add(rows, "late"), bills: rows.reduce((s, r) => s + Number(r.bills), 0) },
        notes: ["As of today, whatever period is picked."],
      };
    },
  },
];
