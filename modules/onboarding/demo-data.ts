import type { ItemSeed } from "@/modules/catalog";
import type { OrgType } from "@/modules/platform/client";
/** Demo tenant for development: a temple, since that's the first customer segment. */
export const DEMO_ORG = {
  name: "Sri Demo Devasthanam",
  nameLocal: "శ్రీ డెమో దేవస్థానం",
  orgType: "temple" as OrgType,
  localLanguage: "te",
  logoUrl: "/logo.svg",
  labels: { appTitle: { en: "Prasadam Projections", te: "ప్రసాదం అంచనాలు" } },
};

export const DEMO_ITEMS: ItemSeed[] = [
  { name: "Laddu", nameLocal: "లడ్డు", unit: "pcs", category: "Prasadam", shelfLifeDays: 15, storage: "PRAS" },
  { name: "Kalyana Laddu", nameLocal: "కళ్యాణ లడ్డు", unit: "pcs", category: "Prasadam", shelfLifeDays: 15, storage: "PRAS" },
  { name: "Vada", nameLocal: "వడ", unit: "pcs", category: "Prasadam", shelfLifeDays: 2, storage: "PRAS" },
  { name: "Appam", nameLocal: "అప్పం", unit: "pcs", category: "Prasadam", shelfLifeDays: 3, storage: "PRAS" },
  { name: "Pulihora", nameLocal: "పులిహోర", unit: "kg", category: "Prasadam", shelfLifeDays: 1, storage: "PRAS" },
  { name: "Chakkera Pongali", nameLocal: "చక్కెర పొంగలి", unit: "kg", category: "Prasadam", shelfLifeDays: 1, storage: "PRAS" },
  { name: "Daddojanam", nameLocal: "దద్దోజనం", unit: "kg", category: "Prasadam", shelfLifeDays: 1, storage: "PRAS" },
  { name: "Katte Pongali", nameLocal: "కట్టె పొంగలి", unit: "kg", category: "Prasadam", shelfLifeDays: 1, storage: "PRAS" },
  { name: "Kesari", nameLocal: "కేసరి", unit: "kg", category: "Prasadam", shelfLifeDays: 2, storage: "PRAS" },
  { name: "Panchamrutham", nameLocal: "పంచామృతం", unit: "ltr", category: "Prasadam", shelfLifeDays: 1, storage: "COLD" },
];

export const DEMO_RAW_MATERIALS: ItemSeed[] = [
  { name: "Bengal gram flour (Besan)", nameLocal: "శనగపిండి", unit: "kg", category: "Grains & pulses", shelfLifeDays: 180, storage: "DRY" },
  { name: "Raw rice", nameLocal: "బియ్యం", unit: "kg", category: "Grains & pulses", shelfLifeDays: 365, storage: "DRY" },
  { name: "Sugar", nameLocal: "చక్కెర", unit: "kg", category: "Sugar & jaggery", shelfLifeDays: 730, storage: "DRY" },
  { name: "Jaggery", nameLocal: "బెల్లం", unit: "kg", category: "Sugar & jaggery", shelfLifeDays: 180, storage: "DRY" },
  { name: "Ghee", nameLocal: "నెయ్యి", unit: "kg", category: "Oils & ghee", shelfLifeDays: 270, storage: "DRY" },
  { name: "Groundnut oil", nameLocal: "వేరుశనగ నూనె", unit: "ltr", category: "Oils & ghee", shelfLifeDays: 180, storage: "DRY" },
  { name: "Milk", nameLocal: "పాలు", unit: "ltr", category: "Dairy", shelfLifeDays: 2, storage: "COLD" },
  { name: "Curd", nameLocal: "పెరుగు", unit: "kg", category: "Dairy", shelfLifeDays: 3, storage: "COLD" },
  { name: "Cashew nuts", nameLocal: "జీడిపప్పు", unit: "kg", category: "Dry fruits & nuts", shelfLifeDays: 180, storage: "DRY" },
  { name: "Cardamom", nameLocal: "యాలకులు", unit: "kg", category: "Spices", shelfLifeDays: 365, storage: "DRY" },
  { name: "Tamarind", nameLocal: "చింతపండు", unit: "kg", category: "Spices", shelfLifeDays: 365, storage: "DRY" },
];

export const DEMO_PACKING: ItemSeed[] = [
  { name: "Laddu cover", nameLocal: "లడ్డు కవర్", unit: "pcs", category: "Covers & boxes", shelfLifeDays: 365, storage: "DRY" },
  { name: "Prasadam box (small)", nameLocal: "ప్రసాదం డబ్బా (చిన్న)", unit: "pcs", category: "Covers & boxes", shelfLifeDays: 365, storage: "DRY" },
  { name: "Leaf cup (donne)", nameLocal: "ఆకు దొన్నె", unit: "pcs", category: "Cups & plates", shelfLifeDays: 180, storage: "DRY" },
  { name: "Paper bag", nameLocal: "కాగితపు సంచి", unit: "pcs", category: "Covers & boxes", shelfLifeDays: 365, storage: "DRY" },
  { name: "Sticker label", nameLocal: "లేబుల్", unit: "pcs", category: "Labels", shelfLifeDays: 365, storage: "DRY" },
];

/** Demo recipes (illustrative quantities — the kitchen should confirm real ones). */
export const DEMO_BOMS: { product: string; outputQty: number; lines: { component: string; qty: number; wastagePct?: number }[] }[] = [
  {
    product: "Laddu",
    outputQty: 100,
    lines: [
      { component: "Bengal gram flour (Besan)", qty: 3.5 },
      { component: "Sugar", qty: 7 },
      { component: "Ghee", qty: 2.5, wastagePct: 2 },
      { component: "Cashew nuts", qty: 0.5 },
      { component: "Cardamom", qty: 0.05 },
      { component: "Laddu cover", qty: 100, wastagePct: 3 },
    ],
  },
  {
    product: "Pulihora",
    outputQty: 10,
    lines: [
      { component: "Raw rice", qty: 4 },
      { component: "Tamarind", qty: 0.4 },
      { component: "Groundnut oil", qty: 0.6, wastagePct: 2 },
      { component: "Leaf cup (donne)", qty: 80, wastagePct: 5 },
    ],
  },
];

/** Demo vendors (fictional) and what each usually supplies, with a usual price per unit (₹). */
export const DEMO_VENDORS: { name: string; contactPerson: string; phone: string; address: string; supplies: Record<string, number> }[] = [
  {
    name: "Sri Lakshmi Traders",
    contactPerson: "Ramesh",
    phone: "9000000001",
    address: "Main Bazaar",
    supplies: { "Bengal gram flour (Besan)": 95, "Raw rice": 52, Sugar: 44, Jaggery: 60, Tamarind: 160, Cardamom: 2400, "Cashew nuts": 850 },
  },
  { name: "Venkateswara Ghee & Oils", contactPerson: "Suresh", phone: "9000000002", address: "Oil Mill Road", supplies: { Ghee: 620, "Groundnut oil": 190 } },
  { name: "Gokul Dairy", contactPerson: "Krishna", phone: "9000000003", address: "Dairy Colony", supplies: { Milk: 56, Curd: 70 } },
  {
    name: "Balaji Packaging",
    contactPerson: "Venu",
    phone: "9000000004",
    address: "Industrial Estate",
    supplies: { "Laddu cover": 0.6, "Prasadam box (small)": 4.5, "Leaf cup (donne)": 1.2, "Paper bag": 2, "Sticker label": 0.3 },
  },
];

/** Demo counter prices (₹ per unit). */
export const DEMO_SALE_PRICES: Record<string, number> = {
  Laddu: 50,
  "Kalyana Laddu": 200,
  Vada: 20,
  Appam: 20,
  Pulihora: 200,
  "Chakkera Pongali": 200,
  Daddojanam: 200,
  "Katte Pongali": 200,
  Kesari: 200,
  Panchamrutham: 300,
};
