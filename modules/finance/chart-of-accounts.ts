/**
 * Default chart of accounts for a temple / trust (see docs/finance-accounts.md). Seeded for
 * every entity with the same codes, so statements of several entities line up for the EO.
 * `key` = the fixed role an account plays in automatic postings.
 */
export type AccountType = "asset" | "liability" | "fund" | "income" | "expense";

interface ChartRow {
  code: string;
  name: string;
  nameLocal: string;
  type: AccountType;
  group: string;
  isCash?: boolean;
  key?: string;
  /** wording for businesses that are not temples (shops, traders…) */
  business?: { name: string; nameLocal: string };
  /** only for businesses that are not temples (a shop's running costs) */
  businessOnly?: boolean;
}

export const CHART: ChartRow[] = [
  // assets
  { code: "1101", name: "Cash at prasadam counter", nameLocal: "ప్రసాదం కౌంటర్ నగదు", type: "asset", group: "Cash & bank", isCash: true, key: "cash_counter", business: { name: "Cash in hand", nameLocal: "చేతిలో నగదు" } },
  { code: "1102", name: "Cash in office", nameLocal: "కార్యాలయ నగదు", type: "asset", group: "Cash & bank", isCash: true, key: "cash_office" },
  { code: "1111", name: "Bank account", nameLocal: "బ్యాంకు ఖాతా", type: "asset", group: "Cash & bank", isCash: true, key: "bank" },
  { code: "1201", name: "Stock: raw materials", nameLocal: "ముడి సరుకుల నిల్వ", type: "asset", group: "Stock", key: "stock_raw" },
  { code: "1202", name: "Stock: packing materials", nameLocal: "ప్యాకింగ్ సామగ్రి నిల్వ", type: "asset", group: "Stock", key: "stock_packing" },
  { code: "1203", name: "Stock: goods for sale", nameLocal: "అమ్మకానికి సరుకుల నిల్వ", type: "asset", group: "Stock", key: "stock_goods" },
  { code: "1301", name: "Advances to vendors", nameLocal: "సరఫరాదారులకు అడ్వాన్సులు", type: "asset", group: "Advances & deposits" },
  { code: "1302", name: "Deposits", nameLocal: "డిపాజిట్లు", type: "asset", group: "Advances & deposits" },
  { code: "1401", name: "Sundry debtors (clients)", nameLocal: "ఖాతాదారుల నుండి రావలసినవి", type: "asset", group: "Receivables", key: "debtors" },
  // liabilities
  { code: "2101", name: "Sundry creditors (vendors)", nameLocal: "సరఫరాదారులకు బాకీ", type: "liability", group: "Payables", key: "creditors" },
  { code: "2201", name: "TDS payable", nameLocal: "TDS చెల్లించవలసినది", type: "liability", group: "Payables" },
  { code: "2301", name: "Other payables", nameLocal: "ఇతర చెల్లింపులు", type: "liability", group: "Payables" },
  // funds
  { code: "3101", name: "General fund", nameLocal: "సాధారణ నిధి", type: "fund", group: "Funds", key: "general_fund" },
  { code: "3201", name: "Corpus / endowment fund", nameLocal: "మూల నిధి", type: "fund", group: "Funds", key: "corpus" },
  { code: "3901", name: "Opening balance difference", nameLocal: "ప్రారంభ నిల్వ తేడా", type: "fund", group: "Funds", key: "opening_diff" },
  // income
  { code: "4101", name: "Prasadam sales", nameLocal: "ప్రసాదం అమ్మకాలు", type: "income", group: "Income", key: "sales", business: { name: "Sales", nameLocal: "అమ్మకాలు" } },
  { code: "4201", name: "Hundi collections", nameLocal: "హుండీ ఆదాయం", type: "income", group: "Income", key: "hundi" },
  { code: "4301", name: "Donations (cash / bank)", nameLocal: "విరాళాలు", type: "income", group: "Income", key: "donations" },
  { code: "4302", name: "Donations in kind", nameLocal: "వస్తు రూపంలో విరాళాలు", type: "income", group: "Income", key: "donations_kind" },
  { code: "4401", name: "Seva / pooja tickets", nameLocal: "సేవ / పూజ టికెట్లు", type: "income", group: "Income" },
  { code: "4501", name: "Interest received", nameLocal: "వడ్డీ ఆదాయం", type: "income", group: "Income" },
  { code: "4601", name: "Rent received", nameLocal: "అద్దె ఆదాయం", type: "income", group: "Income" },
  { code: "4901", name: "Other income", nameLocal: "ఇతర ఆదాయం", type: "income", group: "Income" },
  // expenses
  { code: "5001", name: "Cost of goods sold", nameLocal: "అమ్మిన సరుకుల ఖర్చు", type: "expense", group: "Expenditure", key: "cogs" },
  { code: "5101", name: "Materials consumed", nameLocal: "వినియోగించిన సరుకులు", type: "expense", group: "Expenditure", key: "consumed" },
  { code: "5102", name: "Expired / wasted stock", nameLocal: "గడువు ముగిసిన / వృథా నిల్వ", type: "expense", group: "Expenditure", key: "wastage" },
  { code: "5103", name: "Stock count differences", nameLocal: "నిల్వ లెక్కింపు తేడాలు", type: "expense", group: "Expenditure", key: "stock_diff" },
  { code: "5201", name: "Salaries & wages", nameLocal: "జీతాలు", type: "expense", group: "Expenditure" },
  { code: "5301", name: "Pooja materials", nameLocal: "పూజా సామగ్రి", type: "expense", group: "Expenditure" },
  { code: "5401", name: "Electricity & water", nameLocal: "విద్యుత్ & నీరు", type: "expense", group: "Expenditure" },
  { code: "5501", name: "Repairs & maintenance", nameLocal: "మరమ్మతులు", type: "expense", group: "Expenditure" },
  { code: "5601", name: "Bank charges", nameLocal: "బ్యాంకు ఛార్జీలు", type: "expense", group: "Expenditure" },
  { code: "5701", name: "Statutory contributions (Endowments Dept.)", nameLocal: "దేవాదాయ శాఖ చెల్లింపులు", type: "expense", group: "Expenditure" },
  { code: "5801", name: "Packing: bottles, covers, boxes", nameLocal: "ప్యాకింగ్: సీసాలు, కవర్లు, డబ్బాలు", type: "expense", group: "Expenditure", businessOnly: true },
  { code: "5802", name: "Transport & delivery", nameLocal: "రవాణా, డెలివరీ", type: "expense", group: "Expenditure", businessOnly: true },
  { code: "5803", name: "Rent", nameLocal: "అద్దె", type: "expense", group: "Expenditure", businessOnly: true },
  { code: "5804", name: "Phone & internet", nameLocal: "ఫోన్, ఇంటర్నెట్", type: "expense", group: "Expenditure", businessOnly: true },
  { code: "5901", name: "Other expenses", nameLocal: "ఇతర ఖర్చులు", type: "expense", group: "Expenditure" },
];

/** Debit-nature accounts grow with debits (assets, expenses); the rest with credits. */
export const debitNature = (t: AccountType) => t === "asset" || t === "expense";
