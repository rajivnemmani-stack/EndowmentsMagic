import type { OrgDTO } from "@/modules/platform/client";

/** The signed-in user as the browser sees it. */
export interface MeDTO {
  id: number;
  username: string;
  displayName: string;
  role: { id: number; code: string; name: string };
  permissions: string[];
  mustChangePassword: boolean;
  /** false = POC mode: no login needed (see AUTH_REQUIRED) */
  authRequired: boolean;
  /** signed in with a real session (vs the POC default admin) */
  viaSession: boolean;
  /** the entity (temple / unit) currently being worked in */
  entity: { id: number; name: string; role: string };
  /** the active entity's profile (name, logo, colours, languages) — for the header on every screen */
  org: OrgDTO;
  /** every entity of the active business this person can access, with their role there */
  entities: { id: number; name: string; role: string }[];
  /** the active business: its plan and switched-on modules; suspended = nothing can be done */
  tenant: { id: number; name: string; plan: string; modules: string[]; suspended: boolean };
  /** businesses this person can open (switching = opening one of its entities) */
  tenants: { id: number; name: string; entityId: number }[];
  isPlatformAdmin: boolean;
  email: string | null;
  /** mobile number on file */
  phone: string | null;
  /** POC mode only: other accounts you can switch to for testing */
  switchable?: { username: string; displayName: string; role: string }[];
}

export interface RoleDTO {
  id: number;
  code: string;
  name: string;
  description: string | null;
  permissions: string[];
  isSystem: boolean;
  userCount: number;
  updatedBy: string;
  updatedAt: string;
}

export interface UserDTO {
  id: number;
  username: string;
  displayName: string;
  phone: string | null;
  email: string | null;
  roleId: number;
  active: boolean;
  mustChangePassword: boolean;
  locked: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  createdBy: string | null;
  updatedBy: string;
  updatedAt: string;
  /** other entities this person can work in (only those the viewer also manages) */
  otherAccess: { orgId: number; orgName: string; role: string; active: boolean }[];
}
