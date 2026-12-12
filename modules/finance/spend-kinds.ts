import { msg } from "@/modules/platform/client";

/**
 * What a shop's money goes on besides paying vendors: the running costs that come off its profit
 * (account codes of the chart; the accounts exist for every business that is not a temple).
 */
export const SPEND_CATEGORIES: { code: string; label: string; hint?: string }[] = [
  { code: "5801", label: msg("Packing: bottles, covers, boxes") },
  { code: "5802", label: msg("Transport & delivery") },
  { code: "5803", label: msg("Rent") },
  { code: "5201", label: msg("Salaries & wages") },
  { code: "5401", label: msg("Electricity & water") },
  { code: "5804", label: msg("Phone & internet") },
  { code: "5601", label: msg("Bank charges") },
  { code: "5901", label: msg("Other expenses") },
];
