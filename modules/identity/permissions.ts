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
  { code: "reports.view", module: "Reports", en: "View and export reports (only for modules the role can see)", te: "నివేదికలు చూడటం, ఎగుమతి" },
  { code: "dashboard.view", module: "Reports", en: "EO dashboard: metrics and charts across all entities the user can access", te: "EO డాష్‌బోర్డ్: అన్ని సంస్థల గణాంకాలు" },
  { code: "entities.manage", module: "Administration", en: "Create entities (temples / units) and give people access to them", te: "సంస్థలను సృష్టించడం, ప్రాప్యత ఇవ్వడం" },
  { code: "accounts.view", module: "Accounts", en: "See the books: day book, ledgers, statements", te: "ఖాతా పుస్తకాలు, నివేదికలు చూడటం" },
  { code: "accounts.post", module: "Accounts", en: "Record money received / paid, cash–bank transfers and adjustments", te: "జమ / చెల్లింపులు నమోదు" },
  { code: "accounts.close", module: "Accounts", en: "Lock / unlock periods and edit the chart of accounts", te: "కాలాన్ని లాక్ చేయడం, ఖాతాల జాబితా మార్పు" },
  { code: "settings.edit", module: "Administration", en: "Organization settings & branding", te: "సంస్థ సెట్టింగ్‌లు, బ్రాండింగ్" },
  { code: "users.manage", module: "Administration", en: "Manage users and roles", te: "వినియోగదారులు, పాత్రల నిర్వహణ" },
] as const;

export type Permission = (typeof PERMISSIONS)[number]["code"];
export const ALL_PERMISSIONS: Permission[] = PERMISSIONS.map((p) => p.code);
export const isPermission = (s: string): s is Permission => (ALL_PERMISSIONS as string[]).includes(s);

/** Built-in roles every organization starts with (editable, except the admin role's permissions). */
export const SYSTEM_ROLES: { code: string; name: string; description: string; permissions: Permission[] }[] = [
  { code: "admin", name: "Administrator", description: "Full access, including users, roles and settings", permissions: ALL_PERMISSIONS },
  {
    code: "eo",
    name: "Executive Officer",
    description: "Owns the monthly projection: enters, reviews and submits; maintains items",
    permissions: ["projections.view", "projections.edit", "projections.submit", "dashboard.view", "masters.view", "masters.edit", "prices.edit", "bom.view", "bom.edit", "inventory.view", "inventory.move", "inventory.adjust", "reports.view", "sales.view", "sales.edit", "sales.close", "purchases.view", "purchases.edit", "purchases.receive", "accounts.view", "accounts.post", "accounts.close"],
  },
  {
    code: "clerk",
    name: "Data Entry Clerk",
    description: "Types in sheets and daily sales, records stock and goods received; cannot submit, close days, order or change master data",
    permissions: ["projections.view", "projections.edit", "masters.view", "bom.view", "inventory.view", "inventory.move", "sales.view", "sales.edit", "purchases.view", "purchases.receive"],
  },
  {
    code: "accountant",
    name: "Accountant",
    description: "Keeps the books: records money received and paid, bank deposits and adjustments; sees all reports",
    permissions: ["accounts.view", "accounts.post", "reports.view", "dashboard.view", "sales.view", "purchases.view", "inventory.view", "masters.view"],
  },
  { code: "viewer", name: "Auditor / Viewer", description: "Read-only access", permissions: ["projections.view", "masters.view", "bom.view", "inventory.view", "reports.view", "sales.view", "purchases.view", "dashboard.view", "accounts.view"] },
];

/** Seeded test accounts (POC). Passwords are printed in the README; change them before any real use. */
export const SEED_USERS = [
  { username: "admin", displayName: "Administrator", role: "admin", password: "admin123" },
  { username: "officer", displayName: "Executive Officer", role: "eo", password: "test1234" },
  { username: "accountant", displayName: "Accountant", role: "accountant", password: "test1234" },
  { username: "clerk", displayName: "Data Entry Clerk", role: "clerk", password: "test1234" },
  { username: "auditor", displayName: "Auditor", role: "viewer", password: "test1234" },
];
