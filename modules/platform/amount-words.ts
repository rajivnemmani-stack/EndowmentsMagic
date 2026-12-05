/** Rupees in words, Indian numbering (lakh / crore) — for receipts. */
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function upTo99(n: number): string {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}
function upTo999(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? upTo99(r) : ""].filter(Boolean).join(" ");
}
function whole(n: number): string {
  if (n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  if (crore) parts.push(`${whole(crore)} Crore`);
  n %= 1e7;
  const lakh = Math.floor(n / 1e5);
  if (lakh) parts.push(`${upTo99(lakh)} Lakh`);
  n %= 1e5;
  const th = Math.floor(n / 1000);
  if (th) parts.push(`${upTo99(th)} Thousand`);
  n %= 1000;
  if (n) parts.push(upTo999(n));
  return parts.join(" ");
}

export function rupeesInWords(amount: number): string {
  const r = Math.floor(Math.round(amount * 100) / 100);
  const p = Math.round((amount - r) * 100);
  return `Rupees ${whole(r)}${p ? ` and ${upTo99(p)} Paise` : ""} Only`;
}
