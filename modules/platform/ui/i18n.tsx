"use client";
import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { translate, type Dictionary, type Vars } from "../i18n/core";
import { te as teText } from "../i18n/te";
import type { OrgDTO } from "../types";

/**
 * Tiny dictionary-based i18n (no routing changes needed).
 *  - Screen text: tr with the English text, see ../i18n/core (Telugu in ../i18n/te).
 *  - Menu and wording an organization can rename: t("key") with the dictionaries below.
 *  - Business wording: each organization can override labels (e.g. "Prasadam Projections").
 *  - Item/unit names come from master data (name + nameLocal), not from here.
 * Telugu strings should be reviewed by a native speaker before rollout.
 */
const en = {
  appTitle: "Sales Projections",
  navProjections: "Monthly projections",
  navItems: "Items",
  navSettings: "Settings",
  navHome: "Home",
  navGroupSales: "Sales",
  navGroupStock: "Stock",
  navGroupPurchases: "Purchases",
  navGroupAccounts: "Accounts",
  navGroupSetup: "Setup",
  navBuyPlan: "What to buy",
  navOrders: "Purchase orders",
  navReceipts: "Material receipts",
  navStockBought: "Stock bought",
  navVendors: "Vendors",
  navMoneySpent: "Money spent",
  navCashBank: "Cash & bank",
  navDayBook: "Day book",
  navStatements: "Statements",
  navChart: "Chart of accounts",
  navProducts: "Products",
  navPrices: "Selling prices",
  navRawMaterials: "Raw materials",
  navPacking: "Packing materials",
  navUnits: "Units",
  navStorage: "Storage places",
  navEntities: "Temples / entities",
  navMenu: "Menu",
  navAccount: "My account",
  navInventory: "Stock & batches",
  navBom: "Recipes (BOM)",
  navMasters: "Masters",
  navReports: "Reports",
  navSales: "Daily Sales",
  navPurchases: "Purchases",
  navUsers: "Users & roles",
  navPeople: "Users",
  navDashboard: "Dashboard",
  navAccounts: "Accounts",
  month: "Month",
  draft: "Draft",
  submitted: "Submitted",
  saving: "Saving…",
  savedAt: "Saved {time}",
  saveFailed: "Not saved — retrying",
  submit: "Submit",
  submitting: "Submitting…",
  submittedOn: "Submitted on {date}. This sheet is locked.",
  confirmSubmit: "Submit projections for {month}? The sheet will be locked.",
  printForm: "Print blank form",
  sno: "S.No",
  item: "Item",
  unit: "Unit",
  qty: "Qty",
  searchItem: "Search item…",
  noMatch: "No matching item",
  add: "Add",
  delete: "Delete",
  confirm: "Confirm",
  undo: "Undo",
  deleted: "{item} removed",
  alreadyAdded: "{item} is already in the list",
  items: "Items",
  totals: "Totals",
  toReview: "{n} to review",
  needsReview: "Check this value against the paper",
  emptyGrid: "No items yet. Type an item name above, or read a photo of the sheet.",
  sourceSheet: "Source sheet",
  dropPhoto: "Drop a photo of the sheet here",
  or: "or",
  browse: "Choose file",
  readSheet: "Read sheet",
  reading: "Reading…",
  readWithAi: "Read with AI",
  discard: "Discard photo",
  collapse: "Hide photo",
  expand: "Show photo",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  fit: "Fit",
  readResult: "Read {n} items · {r} need review",
  noQr: "This is not the printed form (no QR code found). Use AI to read it, or type the rows.",
  wrongSheet: "This form is for {period}, not the month open here.",
  markersNotFound: "Could not find the 4 corner squares. Retake the photo with the whole page visible.",
  aiNotConfigured: "AI reading is not set up yet (add an API key in .env.local).",
  aiFailed: "AI reading failed: {msg}",
  qtyErr_required: "Enter a quantity",
  qtyErr_format: "Numbers only",
  qtyErr_decimals: "Max 2 decimal places",
  qtyErr_whole: "Whole numbers only for this item",
  qtyErr_min: "Must be more than 0",
  qtyErr_max: "Max 10,000",
  pickItem: "Pick an item from the list",
  wasValue: "was {v}",
  // ---- master data screens ----
  itemsTitle: "Item master",
  settingsTitle: "Settings",
  tabItems: "Items",
  tabUnits: "Units",
  tabCategories: "Categories",
  searchItems: "Search name or code…",
  allCategories: "All categories",
  showInactive: "Show inactive",
  newItem: "New item",
  editItem: "Edit item",
  newUnit: "New unit",
  newCategory: "New category",
  code: "Code",
  name: "Name (English)",
  nameLocal: "Name ({lang})",
  nameLocalPlain: "Local name",
  category: "Category",
  status: "Status",
  active: "Active",
  inactive: "Inactive",
  decimals: "Decimals",
  allowDecimal: "Allow decimals (e.g. 120.50)",
  wholeOnly: "Whole numbers",
  order: "Order",
  moveUp: "Move up",
  moveDown: "Move down",
  save: "Save",
  saved: "Saved",
  cancel: "Cancel",
  edit: "Edit",
  deactivate: "Deactivate",
  activate: "Activate",
  remove: "Remove",
  none: "None",
  required: "Required",
  noItems: "No items yet. Add the first one.",
  noMatches: "No items match.",
  itemsCount: "{n} items · {a} active",
  orderHint: "Order here = order on the printed form and pick lists.",
  inactiveHint: "Inactive items disappear from new sheets and forms; past months keep them.",
  confirmRemove: "Remove {name}? This cannot be undone.",
  orgProfile: "Organization",
  orgName: "Name (English)",
  orgNameLocal: "Name (local language)",
  orgType: "Business type",
  type_temple: "Temple / Devasthanam",
  type_retail: "Retail shop",
  type_restaurant: "Restaurant / Canteen",
  type_manufacturing: "Manufacturing",
  type_other: "Other",
  localLanguage: "Second language",
  englishOnly: "English only",
  branding: "Branding",
  logoUrl: "Logo URL",
  bannerUrl: "Banner image URL",
  brandColor: "Header colour",
  wording: "Wording",
  moduleTitle: "Projection screen title",
  moduleTitleLocal: "Title ({lang})",
  preview: "Preview",
  navApprovals: "Approvals",
  navGroupPayments: "Payments",
  navPayDashboard: "Dues dashboard",
  navToReceive: "To receive (Received)",
  navToPay: "To pay (Paid)",
  navClients: "Clients",
  navAccess: "Access by module",
  navBills: "Bills",
  navCustomers: "Customers",
  navResellers: "Resellers",
  navMessages: "Messages",
  navPlatform: "Businesses (platform)",
  apWaiting: "Waiting for me",
  apMine: "My requests",
  apAll: "All requests",
  apApprove: "Approve",
  apReject: "Reject",
  apWithdraw: "Withdraw",
  apNow: "Now",
  apProposed: "Proposed",
  apFlow: "Approval flow",
  apEarlier: "Earlier requests for this record",
  apNone: "Nothing here.",
  apSent: "Sent to the Executive Officer for approval",
  apBell: "Approvals and notifications",
  apReason: "Reason",
  st_pending: "Waiting",
  st_applying: "Applying",
  st_approved: "Approved",
  st_rejected: "Rejected",
  st_withdrawn: "Withdrawn",
  st_failed: "Could not apply",
};

type Dict = typeof en;

/** Telugu: keys missing here fall back to English (so new screens can ship before translation). */
const te: Partial<Dict> = {
  appTitle: "అమ్మకాల అంచనాలు",
  navProjections: "అంచనాలు",
  navItems: "వస్తువులు",
  navSettings: "సెట్టింగ్‌లు",
  navHome: "హోమ్",
  navGroupSales: "అమ్మకాలు",
  navGroupStock: "నిల్వ",
  navGroupPurchases: "కొనుగోళ్లు",
  navGroupAccounts: "లెక్కలు",
  navGroupSetup: "సెటప్",
  navBuyPlan: "ఏమి కొనాలి",
  navOrders: "కొనుగోలు ఆర్డర్లు",
  navReceipts: "సరుకు రసీదులు",
  navStockBought: "కొన్న సరుకు",
  navVendors: "సరఫరాదారులు",
  navMoneySpent: "ఖర్చులు",
  navCashBank: "నగదు & బ్యాంకు",
  navDayBook: "రోజు పుస్తకం",
  navStatements: "ఆర్థిక నివేదికలు",
  navChart: "ఖాతాల జాబితా",
  navProducts: "ఉత్పత్తులు",
  navPrices: "అమ్మకపు ధరలు",
  navRawMaterials: "ముడి సరుకులు",
  navPacking: "ప్యాకింగ్ సామగ్రి",
  navUnits: "కొలమానాలు",
  navStorage: "నిల్వ స్థలాలు",
  navEntities: "దేవాలయాలు / సంస్థలు",
  navMenu: "మెనూ",
  navAccount: "నా ఖాతా",
  navInventory: "నిల్వ",
  navBom: "తయారీ పట్టిక (BOM)",
  navMasters: "మాస్టర్లు",
  navApprovals: "ఆమోదాలు",
  navGroupPayments: "చెల్లింపులు",
  navPayDashboard: "బకాయిల డాష్‌బోర్డ్",
  navToReceive: "రావలసినవి (వసూలు)",
  navToPay: "చెల్లించవలసినవి (చెల్లింపు)",
  navClients: "ఖాతాదారులు",
  navAccess: "మాడ్యూల్ వారీ అనుమతులు",
  navBills: "బిల్లులు",
  navCustomers: "కస్టమర్లు",
  navResellers: "రీసెల్లర్లు",
  navMessages: "సందేశాలు",
  navPlatform: "వ్యాపారాలు (ప్లాట్‌ఫారమ్)",
  apWaiting: "నా ఆమోదం కోసం",
  apMine: "నా అభ్యర్థనలు",
  apAll: "అన్ని అభ్యర్థనలు",
  apApprove: "ఆమోదించు",
  apReject: "తిరస్కరించు",
  apWithdraw: "వెనక్కి తీసుకో",
  apNow: "ప్రస్తుతం",
  apProposed: "ప్రతిపాదన",
  apFlow: "ఆమోద క్రమం",
  apEarlier: "ఈ రికార్డుపై మునుపటి అభ్యర్థనలు",
  apNone: "ఏమీ లేవు.",
  apSent: "కార్యనిర్వహణ అధికారి ఆమోదానికి పంపబడింది",
  apBell: "ఆమోదాలు, సమాచారం",
  apReason: "కారణం",
  st_pending: "వేచి ఉంది",
  st_applying: "అమలవుతోంది",
  st_approved: "ఆమోదించబడింది",
  st_rejected: "తిరస్కరించబడింది",
  st_withdrawn: "వెనక్కి తీసుకోబడింది",
  st_failed: "అమలు కాలేదు",
  navReports: "నివేదికలు",
  navSales: "రోజువారీ అమ్మకాలు",
  navPurchases: "కొనుగోళ్లు",
  navUsers: "వినియోగదారులు & పాత్రలు",
  navPeople: "వినియోగదారులు",
  navDashboard: "డాష్‌బోర్డ్",
  navAccounts: "లెక్కలు",
  month: "నెల",
  draft: "డ్రాఫ్ట్",
  submitted: "సమర్పించబడింది",
  saving: "సేవ్ అవుతోంది…",
  savedAt: "{time}కు సేవ్ అయింది",
  saveFailed: "సేవ్ కాలేదు — మళ్లీ ప్రయత్నిస్తోంది",
  submit: "సమర్పించు",
  submitting: "సమర్పిస్తోంది…",
  submittedOn: "{date}న సమర్పించబడింది. ఈ షీట్ లాక్ చేయబడింది.",
  confirmSubmit: "{month} అంచనాలను సమర్పించాలా? షీట్ లాక్ అవుతుంది.",
  printForm: "ఖాళీ ఫారం ముద్రించు",
  sno: "క్ర.సం.",
  item: "వస్తువు",
  unit: "కొలత",
  qty: "పరిమాణం",
  searchItem: "వస్తువు వెతకండి…",
  noMatch: "సరిపోయే వస్తువు లేదు",
  add: "జోడించు",
  delete: "తొలగించు",
  confirm: "నిర్ధారించు",
  undo: "రద్దు చేయి",
  deleted: "{item} తొలగించబడింది",
  alreadyAdded: "{item} ఇప్పటికే జాబితాలో ఉంది",
  items: "వస్తువులు",
  totals: "మొత్తం",
  toReview: "{n} సరిచూడాలి",
  needsReview: "ఈ విలువను కాగితంతో సరిచూడండి",
  emptyGrid: "ఇంకా వస్తువులు లేవు. పైన వస్తువు పేరు టైప్ చేయండి, లేదా షీట్ ఫోటో చదవండి.",
  sourceSheet: "మూల షీట్",
  dropPhoto: "షీట్ ఫోటోను ఇక్కడ వదలండి",
  or: "లేదా",
  browse: "ఫైల్ ఎంచుకోండి",
  readSheet: "షీట్ చదువు",
  reading: "చదువుతోంది…",
  readWithAi: "AI తో చదువు",
  discard: "ఫోటో తీసివేయి",
  collapse: "ఫోటో దాచు",
  expand: "ఫోటో చూపు",
  zoomIn: "పెద్దది",
  zoomOut: "చిన్నది",
  fit: "సరిపెట్టు",
  readResult: "{n} వస్తువులు చదివింది · {r} సరిచూడాలి",
  noQr: "ఇది ముద్రిత ఫారం కాదు (QR కోడ్ లేదు). AI తో చదవండి, లేదా వరుసలు టైప్ చేయండి.",
  wrongSheet: "ఈ ఫారం {period} నెలది, ఇక్కడ తెరిచిన నెలది కాదు.",
  markersNotFound: "4 మూలల చతురస్రాలు కనబడలేదు. పేజీ మొత్తం కనిపించేలా మళ్లీ ఫోటో తీయండి.",
  aiNotConfigured: "AI చదవడం ఇంకా సెటప్ కాలేదు (.env.local లో API కీ జోడించండి).",
  aiFailed: "AI చదవడం విఫలమైంది: {msg}",
  qtyErr_required: "పరిమాణం నమోదు చేయండి",
  qtyErr_format: "సంఖ్యలు మాత్రమే",
  qtyErr_decimals: "గరిష్టంగా 2 దశాంశ స్థానాలు",
  qtyErr_whole: "ఈ వస్తువుకు పూర్ణ సంఖ్యలు మాత్రమే",
  qtyErr_min: "0 కంటే ఎక్కువ ఉండాలి",
  qtyErr_max: "గరిష్టం 10,000",
  pickItem: "జాబితా నుండి వస్తువును ఎంచుకోండి",
  wasValue: "ముందు {v}",
  itemsTitle: "వస్తువుల జాబితా",
  settingsTitle: "సెట్టింగ్‌లు",
  tabItems: "వస్తువులు",
  tabUnits: "కొలతలు",
  tabCategories: "వర్గాలు",
  searchItems: "పేరు లేదా కోడ్ వెతకండి…",
  allCategories: "అన్ని వర్గాలు",
  showInactive: "నిలిపివేసినవి చూపు",
  newItem: "కొత్త వస్తువు",
  editItem: "వస్తువు మార్చు",
  newUnit: "కొత్త కొలత",
  newCategory: "కొత్త వర్గం",
  code: "కోడ్",
  name: "పేరు (ఇంగ్లీష్)",
  nameLocal: "పేరు ({lang})",
  nameLocalPlain: "స్థానిక పేరు",
  category: "వర్గం",
  status: "స్థితి",
  active: "చురుకు",
  inactive: "నిలిపివేయబడింది",
  decimals: "దశాంశాలు",
  allowDecimal: "దశాంశాలు అనుమతించు (ఉదా. 120.50)",
  wholeOnly: "పూర్ణ సంఖ్యలు",
  order: "క్రమం",
  moveUp: "పైకి",
  moveDown: "కిందికి",
  save: "సేవ్",
  saved: "సేవ్ అయింది",
  cancel: "రద్దు",
  edit: "మార్చు",
  deactivate: "నిలిపివేయి",
  activate: "చురుకు చేయి",
  remove: "తొలగించు",
  none: "ఏదీ లేదు",
  required: "తప్పనిసరి",
  noItems: "ఇంకా వస్తువులు లేవు. మొదటిది జోడించండి.",
  noMatches: "సరిపోలే వస్తువులు లేవు.",
  itemsCount: "{n} వస్తువులు · {a} చురుకు",
  orderHint: "ఇక్కడి క్రమమే ముద్రిత ఫారం, జాబితాల్లో క్రమం.",
  inactiveHint: "నిలిపివేసిన వస్తువులు కొత్త షీట్లలో రావు; గత నెలల్లో ఉంటాయి.",
  confirmRemove: "{name} తొలగించాలా? తిరిగి పొందలేరు.",
  orgProfile: "సంస్థ",
  orgName: "పేరు (ఇంగ్లీష్)",
  orgNameLocal: "పేరు (స్థానిక భాష)",
  orgType: "వ్యాపార రకం",
  type_temple: "దేవాలయం / దేవస్థానం",
  type_retail: "దుకాణం",
  type_restaurant: "హోటల్ / క్యాంటీన్",
  type_manufacturing: "తయారీ",
  type_other: "ఇతర",
  localLanguage: "రెండవ భాష",
  englishOnly: "ఇంగ్లీష్ మాత్రమే",
  branding: "బ్రాండింగ్",
  logoUrl: "లోగో URL",
  bannerUrl: "బ్యానర్ చిత్రం URL",
  brandColor: "హెడర్ రంగు",
  wording: "పదాలు",
  moduleTitle: "అంచనా స్క్రీన్ శీర్షిక",
  moduleTitleLocal: "శీర్షిక ({lang})",
  preview: "ముందుచూపు",
};

type Lang = string; // "en" or an organization's local language code
export type MsgKey = keyof Dict;
const DICTS: Record<string, Partial<Dict>> = { en, te };
/** Native names for the language toggle */
/** What i18n needs of a unit (from the catalog): its code and local name. */
type UnitName = { code: string; nameLocal: string | null };

const LANG_NAMES: Record<string, string> = { en: "English", te: "తెలుగు", hi: "हिन्दी", ta: "தமிழ்", kn: "ಕನ್ನಡ", ml: "മലയാളം", mr: "मराठी" };

interface I18n {
  lang: Lang;
  /** the org's second language, if any (toggle shows only then) */
  localLanguage: string | null;
  setLang: (l: Lang) => void;
  langName: (l: Lang) => string;
  t: (key: MsgKey, vars?: Record<string, string | number>) => string;
  unitLabel: (code: string) => string;
  /** screen text and server messages, by their English wording */
  tr: (text: string, vars?: Vars) => string;
  /** for toLocaleDateString / toLocaleString */
  locale: string;
  /** called once the organization (and its units / master data) are loaded */
  configure: (cfg: { org?: OrgDTO; units?: UnitName[]; names?: Named[] }) => void;
}

/** A piece of master data that has its own local-language name. */
type Named = { name: string; nameLocal: string | null };
const TEXT: Record<string, Dictionary> = { te: teText };

const Ctx = createContext<I18n | null>(null);

// language preference lives in localStorage; useSyncExternalStore keeps SSR ("en") and the browser in sync
const LANG_KEY = "tp.lang";
const LANG_EVENT = "tp-lang";
function subscribeLang(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(LANG_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(LANG_EVENT, cb);
  };
}
const readLang = (): Lang => localStorage.getItem(LANG_KEY) || "en";

export function I18nProvider({ children }: { children: ReactNode }) {
  const stored = useSyncExternalStore(subscribeLang, readLang, () => "en");
  const [org, setOrg] = useState<OrgDTO | null>(null);
  const [units, setUnits] = useState<UnitName[]>([]);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const localLanguage = org?.localLanguage ?? null;
  // only English or this org's local language are valid choices; before the org is known
  // (sign-in, print pages) the saved choice stands
  const lang = !org || stored === localLanguage ? stored : "en";

  const setLang = useCallback((l: Lang) => {
    localStorage.setItem(LANG_KEY, l);
    document.documentElement.lang = l;
    window.dispatchEvent(new Event(LANG_EVENT));
  }, []);
  const t = useCallback(
    (key: MsgKey, vars?: Record<string, string | number>) => {
      // org wording (current language) → built-in dictionary → org wording (English) → English
      const override = org?.labels?.[key as keyof OrgDTO["labels"]];
      let s = override?.[lang] ?? DICTS[lang]?.[key] ?? override?.en ?? en[key];
      if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
      return s;
    },
    [lang, org],
  );
  const unitLabel = useCallback(
    (code: string) => {
      const u = units.find((x) => x.code === code);
      if (lang === "en") return code;
      // a business's own local name first, else the language's word for the common units (pcs, kg…)
      return u?.nameLocal || translate(TEXT[lang], code, undefined, () => undefined);
    },
    [lang, units],
  );
  const configure = useCallback((cfg: { org?: OrgDTO; units?: UnitName[]; names?: Named[] }) => {
    if (cfg.org) setOrg(cfg.org);
    if (cfg.units) setUnits(cfg.units);
    if (cfg.names) setNames(new Map(cfg.names.flatMap((n) => (n.nameLocal ? [[n.name, n.nameLocal] as const] : []))));
  }, []);
  const tr = useCallback((text: string, vars?: Vars) => translate(TEXT[lang], text, vars, (s) => names.get(s)), [lang, names]);
  const locale = lang === "en" ? "en-IN" : `${lang}-IN`;
  const langName = useCallback((l: Lang) => LANG_NAMES[l] ?? l, []);
  const value = useMemo(
    () => ({ lang, localLanguage, setLang, langName, t, tr, locale, unitLabel, configure }),
    [lang, localLanguage, setLang, langName, t, tr, locale, unitLabel, configure],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n outside I18nProvider");
  return v;
}

/** Item label in the chosen language first, the other language second (if it has one). */
export function itemNames(item: { name: string; nameLocal: string | null }, lang: Lang) {
  return lang !== "en" && item.nameLocal
    ? { primary: item.nameLocal, secondary: item.name }
    : { primary: item.name, secondary: item.nameLocal ?? "" };
}

/** Translated text inside a server-rendered page: <T>Donation receipt</T>. */
export function T({ children, vars }: { children: string; vars?: Vars }) {
  return useI18n().tr(children, vars);
}
