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
  { code: "bom.view", module: "Production", en: "View bills of materials", te: "బిల్ ఆఫ్ మెటీరియల్స్ చూడటం" },
  { code: "bom.edit", module: "Production", en: "Create / change / activate bills of materials", te: "బిల్ ఆఫ్ మెటీరియల్స్ తయారు / మార్పు / అమలు" },
  { code: "inventory.view", module: "Inventory", en: "View stock, lots, expiry and history", te: "నిల్వ, లాట్లు, గడువు చూడటం" },
  { code: "inventory.move", module: "Inventory", en: "Receive, record production, issue / sell", te: "స్వీకరణ, ఉత్పత్తి నమోదు, జారీ / అమ్మకం" },
  { code: "inventory.adjust", module: "Inventory", en: "Stock corrections and expired write-offs", te: "నిల్వ సవరణలు, గడువు దాటినవి తొలగింపు" },
  { code: "reports.view", module: "Reports", en: "View and export reports (only for modules the role can see)", te: "నివేదికలు చూడటం, ఎగుమతి" },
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
    permissions: ["projections.view", "projections.edit", "projections.submit", "masters.view", "masters.edit", "bom.view", "bom.edit", "inventory.view", "inventory.move", "inventory.adjust", "reports.view"],
  },
  {
    code: "clerk",
    name: "Data Entry Clerk",
    description: "Types in or uploads sheets, records stock movements; cannot submit, adjust or change master data",
    permissions: ["projections.view", "projections.edit", "masters.view", "bom.view", "inventory.view", "inventory.move"],
  },
  { code: "viewer", name: "Auditor / Viewer", description: "Read-only access", permissions: ["projections.view", "masters.view", "bom.view", "inventory.view", "reports.view"] },
];

/** Seeded test accounts (POC). Passwords are printed in the README; change them before any real use. */
export const SEED_USERS = [
  { username: "admin", displayName: "Administrator", role: "admin", password: "admin123" },
  { username: "eo", displayName: "Executive Officer", role: "eo", password: "test1234" },
  { username: "clerk", displayName: "Data Entry Clerk", role: "clerk", password: "test1234" },
  { username: "auditor", displayName: "Auditor", role: "viewer", password: "test1234" },
];
