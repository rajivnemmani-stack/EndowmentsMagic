/**
 * Permission catalogue. Roles are just named sets of these codes, so adding a module means adding
 * codes here (and checking them in its API routes) — no schema change.
 */
export const PERMISSIONS = [
  { code: "projections.view", module: "Projections", en: "View monthly projections", te: "నెలవారీ అంచనాలు చూడటం" },
  { code: "projections.edit", module: "Projections", en: "Enter / edit / upload photos", te: "నమోదు / మార్పు / ఫోటో అప్‌లోడ్" },
  { code: "projections.submit", module: "Projections", en: "Submit (lock) a month", te: "నెలను సమర్పించడం (లాక్)" },
  { code: "masters.view", module: "Master data", en: "View items, units, categories", te: "వస్తువులు, కొలతలు, వర్గాలు చూడటం" },
  { code: "masters.edit", module: "Master data", en: "Add / edit / deactivate items, units, categories", te: "వస్తువులు జోడించడం / మార్చడం / నిలిపివేయడం" },
  { code: "masters.delete", module: "Master data", en: "Permanently delete never-used items", te: "ఎప్పుడూ వాడని వస్తువులను శాశ్వతంగా తొలగించడం" },
  { code: "prices.edit", module: "Master data", en: "Revise selling prices (price master)", te: "అమ్మకపు ధరల సవరణ" },
  { code: "bom.view", module: "Production", en: "View bills of materials", te: "బిల్ ఆఫ్ మెటీరియల్స్ చూడటం" },
  { code: "bom.edit", module: "Production", en: "Create / change / activate bills of materials", te: "బిల్ ఆఫ్ మెటీరియల్స్ తయారు / మార్పు / అమలు" },
  { code: "inventory.view", module: "Inventory", en: "View stock, lots, expiry and history", te: "నిల్వ, లాట్లు, గడువు చూడటం" },
  { code: "inventory.move", module: "Inventory", en: "Receive, record production, issue / sell", te: "స్వీకరణ, ఉత్పత్తి నమోదు, జారీ / అమ్మకం" },
  { code: "inventory.adjust", module: "Inventory", en: "Stock corrections and expired write-offs", te: "నిల్వ సవరణలు, గడువు దాటినవి తొలగింపు" },
  { code: "sales.view", module: "Daily sales", en: "View daily sales", te: "రోజువారీ అమ్మకాలు చూడటం" },
  { code: "sales.edit", module: "Daily sales", en: "Enter daily sales", te: "రోజువారీ అమ్మకాలు నమోదు" },
  { code: "sales.close", module: "Daily sales", en: "Close the day (take sold stock out)", te: "రోజు ముగించడం (అమ్మిన నిల్వ తగ్గింపు)" },
  { code: "sales.reopen", module: "Daily sales", en: "Reopen a closed day (puts the stock back)", te: "ముగిసిన రోజును తిరిగి తెరవడం" },
  { code: "purchases.view", module: "Purchases", en: "View suppliers, purchase plan, orders and receipts", te: "సరఫరాదారులు, కొనుగోలు ప్రణాళిక, ఆర్డర్లు చూడటం" },
  { code: "purchases.edit", module: "Purchases", en: "Manage suppliers, create / send / cancel purchase orders", te: "సరఫరాదారులు, కొనుగోలు ఆర్డర్లు తయారు / పంపడం" },
  { code: "purchases.receive", module: "Purchases", en: "Receive goods against orders (adds stock)", te: "ఆర్డర్ ప్రకారం సరుకు స్వీకరణ (నిల్వ పెరుగుతుంది)" },
  { code: "payments.view", module: "Payments", en: "See dues to pay and to receive, clients and their due dates", te: "చెల్లించవలసిన / రావలసిన బాకీలు, ఖాతాదారులు చూడటం" },
  { code: "payments.edit", module: "Payments", en: "Record bills, payments made and money received; manage clients", te: "బిల్లులు, చెల్లింపులు, వసూళ్లు నమోదు; ఖాతాదారుల నిర్వహణ" },
  { code: "billing.view", module: "Customer bills", en: "See customer bills, customer statements and resellers' sales", te: "కస్టమర్ బిల్లులు, ఖాతా వివరాలు, రీసెల్లర్ల అమ్మకాలు చూడటం" },
  { code: "billing.edit", module: "Customer bills", en: "Make and cancel customer bills; record resellers' sales", te: "కస్టమర్ బిల్లులు తయారు / రద్దు; రీసెల్లర్ల అమ్మకాల నమోదు" },
  { code: "reports.view", module: "Reports", en: "View and export reports (only for modules the role can see)", te: "నివేదికలు చూడటం, ఎగుమతి" },
  { code: "dashboard.view", module: "Reports", en: "EO dashboard: metrics and charts across all entities the user can access", te: "EO డాష్‌బోర్డ్: అన్ని సంస్థల గణాంకాలు" },
  { code: "entities.manage", module: "Administration", en: "Create entities (temples / units) and give people access to them", te: "సంస్థలను సృష్టించడం, ప్రాప్యత ఇవ్వడం" },
  { code: "accounts.view", module: "Accounts", en: "See the books: day book, ledgers, statements", te: "ఖాతా పుస్తకాలు, నివేదికలు చూడటం" },
  { code: "accounts.post", module: "Accounts", en: "Record money received / paid, cash–bank transfers and adjustments", te: "జమ / చెల్లింపులు నమోదు" },
  { code: "accounts.close", module: "Accounts", en: "Lock / unlock periods and edit the chart of accounts", te: "కాలాన్ని లాక్ చేయడం, ఖాతాల జాబితా మార్పు" },
  { code: "settings.edit", module: "Administration", en: "Organization settings & branding", te: "సంస్థ సెట్టింగ్‌లు, బ్రాండింగ్" },
  { code: "users.manage", module: "Administration", en: "Manage users and roles", te: "వినియోగదారులు, పాత్రల నిర్వహణ" },
  { code: "approvals.decide", module: "Approvals", en: "Final authority: approve or reject change requests", te: "తుది అధికారం: మార్పు అభ్యర్థనల ఆమోదం / తిరస్కరణ" },
  { code: "approvals.view", module: "Approvals", en: "See every change request and its approval history (audit)", te: "అన్ని మార్పు అభ్యర్థనలు, ఆమోద చరిత్ర చూడటం" },
  { code: "messages.view", module: "WhatsApp & email", en: "See WhatsApp and email messages sent and received", te: "పంపిన / వచ్చిన వాట్సాప్, ఈమెయిల్ సందేశాలు చూడటం" },
  { code: "messages.manage", module: "WhatsApp & email", en: "Send messages and set payment reminders", te: "సందేశాలు పంపడం, చెల్లింపు గుర్తుచేయడం సెట్ చేయడం" },
] as const;

export type Permission = (typeof PERMISSIONS)[number]["code"];
const ALL_PERMISSIONS: Permission[] = PERMISSIONS.map((p) => p.code);
export const isPermission = (s: string): s is Permission => (ALL_PERMISSIONS as string[]).includes(s);
/** The Administrator is the super user: every permission, including final approval. */
export const ADMIN_PERMISSIONS: Permission[] = ALL_PERMISSIONS;

/** Built-in roles every organization starts with (editable, except the admin role's permissions). */
export const SYSTEM_ROLES: { code: string; name: string; description: string; permissions: Permission[] }[] = [
  { code: "admin", name: "Administrator", description: "Super user: everything, including users, access and final approval; own changes take effect at once", permissions: ADMIN_PERMISSIONS },
  {
    code: "eo",
    name: "Executive Officer",
    description: "Final authority: approves every master change and every change to a submitted transaction; own changes take effect at once",
    permissions: ["approvals.decide", "approvals.view", "billing.view", "billing.edit", "messages.view", "messages.manage", "projections.view", "projections.edit", "projections.submit", "dashboard.view", "masters.view", "masters.edit", "prices.edit", "bom.view", "bom.edit", "inventory.view", "inventory.move", "inventory.adjust", "reports.view", "sales.view", "sales.edit", "sales.close", "purchases.view", "purchases.edit", "purchases.receive", "accounts.view", "accounts.post", "accounts.close", "payments.view", "payments.edit"],
  },
  {
    code: "clerk",
    name: "Data Entry Clerk",
    description: "Types in sheets and daily sales, records stock and goods received; master changes and corrections are sent to the Executive Officer for approval",
    permissions: ["projections.view", "projections.edit", "masters.view", "masters.edit", "bom.view", "inventory.view", "inventory.move", "sales.view", "sales.edit", "sales.reopen", "purchases.view", "purchases.receive", "billing.view", "billing.edit"],
  },
  {
    code: "accountant",
    name: "Accountant",
    description: "Keeps the books: records money received and paid, bank deposits and adjustments; sees all reports",
    permissions: ["accounts.view", "accounts.post", "accounts.close", "payments.view", "payments.edit", "reports.view", "dashboard.view", "sales.view", "purchases.view", "inventory.view", "masters.view", "billing.view", "messages.view"],
  },
  { code: "viewer", name: "Auditor / Viewer", description: "Read-only access", permissions: ["approvals.view", "payments.view", "billing.view", "messages.view", "projections.view", "masters.view", "bom.view", "inventory.view", "reports.view", "sales.view", "purchases.view", "dashboard.view", "accounts.view"] },
];

/**
 * A trading business's built-in roles: the owner, the people who help in the shop, and someone who
 * only looks (an accountant). Only the owner takes money, sees profit, changes prices or manages people.
 */
export const TRADE_ROLES: { code: string; name: string; description: string; permissions: Permission[] }[] = [
  { code: "admin", name: "Owner", description: "Everything: bills, money received, prices, profit, people and settings", permissions: ADMIN_PERMISSIONS },
  {
    code: "staff",
    name: "Staff",
    description: "Makes bills and checks stock. Stays out of money: can't take money, see profit or what stock cost, record purchases, change prices or add people",
    permissions: ["billing.view", "billing.edit", "masters.view", "inventory.view", "inventory.move", "messages.view"],
  },
  {
    code: "viewer",
    name: "Viewer",
    description: "Sees everything, including reports and profit, and changes nothing (for an accountant)",
    permissions: ["billing.view", "payments.view", "masters.view", "inventory.view", "purchases.view", "reports.view", "messages.view", "accounts.view"],
  },
];

/**
 * Staff rights as earlier releases set them up. A business whose Staff role is still exactly one of
 * these (nobody changed it) is moved to the current Staff rights; one the owner changed is left alone.
 */
export const OLD_TRADE_STAFF: Permission[][] = [["billing.view", "billing.edit", "masters.view", "inventory.view", "inventory.move", "purchases.view", "purchases.receive", "messages.view"]];

/** Seeded test accounts (POC). Passwords are printed in the README; change them before any real use. */
export const SEED_USERS = [
  { username: "admin", displayName: "Administrator", role: "admin", password: "admin123" },
  { username: "officer", displayName: "Executive Officer", role: "eo", password: "test1234" },
  { username: "accountant", displayName: "Accountant", role: "accountant", password: "test1234" },
  { username: "clerk", displayName: "Data Entry Clerk", role: "clerk", password: "test1234" },
  { username: "auditor", displayName: "Auditor", role: "viewer", password: "test1234" },
];

// ---------------- module-wise access (user groups = roles) ----------------

/** The modules, in menu order of the permission list. */
export const MODULES: string[] = [...new Set(PERMISSIONS.map((p) => p.module))];
/** none = no access; view = only the module's "see" permissions; full = everything in it; custom = some mix */
export type AccessLevel = "none" | "view" | "full" | "custom";
const inModule = (m: string) => PERMISSIONS.filter((p) => p.module === m).map((p) => p.code as string);
const isView = (code: string) => code.endsWith(".view");
/** modules that have a read-only level */
export const hasViewLevel = (m: string) => inModule(m).some(isView);

export function moduleLevel(perms: Iterable<string>, m: string): AccessLevel {
  const have = new Set(perms);
  const codes = inModule(m);
  const held = codes.filter((c) => have.has(c));
  if (!held.length) return "none";
  if (held.length === codes.length) return "full";
  const views = codes.filter(isView);
  return views.length && held.length === views.length && held.every(isView) ? "view" : "custom";
}

/** The role's permissions with one module set to a level (other modules untouched). */
export function withModuleLevel(perms: Iterable<string>, m: string, level: Exclude<AccessLevel, "custom">): string[] {
  const codes = inModule(m);
  const keep = [...perms].filter((c) => !codes.includes(c));
  const add = level === "full" ? codes : level === "view" ? codes.filter(isView) : [];
  return [...keep, ...add];
}
