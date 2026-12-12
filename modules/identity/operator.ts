import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { ApiError, assertSameOrigin, type Ctx, errorResponse, type Executor, getDb } from "@/modules/platform";
import { organizations } from "@/modules/platform/schema";
import { type Actor, rememberEntity, requireUser } from "./auth";
import { hashPassword, passwordProblem } from "./password";
import { roles, userAccess, users } from "./schema";
import { grantRole } from "./seed";
import { conflict, emailField } from "./users";

/**
 * The platform operator's side: people who run the platform (users.is_platform_admin) create
 * businesses, switch their modules and suspend them. Every platform route goes through
 * `operatorOnly`, so hiding the menu entry is never what keeps others out.
 */

/** Route wrapper for the platform console: same-origin, signed in, and a platform operator. */
export function operatorOnly<C extends Ctx = Ctx>(fn: (req: Request, me: Actor, ctx: C) => Promise<unknown>) {
  return async (req: Request, ctx: C) => {
    try {
      assertSameOrigin(req);
      const me = await requireUser();
      if (!me.isPlatformAdmin) throw new ApiError(403, "forbidden", "Only the platform team can do this");
      const result = await fn(req, me, ctx);
      return result instanceof Response ? result : Response.json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,32}$/, "Username: 3-32 characters, letters, digits, dot, dash, underscore");

/** The first owner of a new business. Signs in with a temporary password, or chooses one from an emailed invitation. */
export const OwnerInput = z
  .object({
    displayName: z.string().trim().min(1, "Owner's name is required").max(80),
    username,
    email: emailField,
    phone: z
      .string()
      .trim()
      .transform((v) => v.replace(/[\s-]/g, ""))
      .refine((v) => v === "" || /^\+?[0-9]{10,15}$/.test(v), "Mobile number: 10-15 digits")
      .nullish()
      .transform((v) => v || null),
    access: z.enum(["password", "invite"]),
    password: z.string().max(128).nullish(),
  })
  .superRefine((o, ctx) => {
    if (!o.email && !o.phone) ctx.addIssue({ code: "custom", path: ["email"], message: "Give the owner's email or mobile number (or both)" });
    if (o.access === "invite" && !o.email) ctx.addIssue({ code: "custom", path: ["email"], message: "An invitation needs the owner's email" });
    if (o.access === "password") {
      const problem = passwordProblem(o.password ?? "");
      if (problem) ctx.addIssue({ code: "custom", path: ["password"], message: problem });
    }
  });

/**
 * A new account with a role in one entity. With a temporary password they must choose their own
 * at first sign-in; without one (invitation) the password is random and unknown to anyone until
 * they set theirs through the link.
 */
export async function createAccount(db: Executor, orgId: number, roleCode: string, o: z.infer<typeof OwnerInput>, by: string): Promise<number> {
  const [role] = await db.select().from(roles).where(and(eq(roles.orgId, orgId), eq(roles.code, roleCode)));
  if (!role) throw new Error(`role ${roleCode} missing in entity ${orgId}`);
  const temporary = o.access === "password" ? o.password! : randomBytes(24).toString("base64url");
  try {
    const [row] = await db
      .insert(users)
      .values({
        orgId,
        username: o.username,
        displayName: o.displayName,
        email: o.email,
        phone: o.phone,
        roleId: role.id,
        passwordHash: await hashPassword(temporary),
        mustChangePassword: o.access === "password",
        createdBy: by,
        updatedBy: by,
      })
      .returning({ id: users.id });
    await db.insert(userAccess).values({ userId: row.id, orgId, roleId: role.id, createdBy: by, updatedBy: by });
    return row.id;
  } catch (e) {
    conflict(e);
  }
}

/** The owners (administrators, not platform staff) of each entity, and how many people work there. */
export async function peopleByEntity(orgIds: number[]): Promise<Map<number, { people: number; owners: { displayName: string; username: string; email: string | null; phone: string | null; lastLoginAt: string | null }[] }>> {
  const out = new Map<number, { people: number; owners: { displayName: string; username: string; email: string | null; phone: string | null; lastLoginAt: string | null }[] }>();
  if (!orgIds.length) return out;
  const db = await getDb();
  const rows = await db
    .select({ orgId: userAccess.orgId, u: users, role: roles.code })
    .from(userAccess)
    .innerJoin(users, eq(users.id, userAccess.userId))
    .innerJoin(roles, eq(roles.id, userAccess.roleId))
    .where(and(inArray(userAccess.orgId, orgIds), eq(userAccess.active, true), eq(users.active, true)))
    .orderBy(asc(users.id));
  for (const r of rows) {
    const e = out.get(r.orgId) ?? { people: 0, owners: [] };
    if (!r.u.isPlatformAdmin) e.people++;
    if (r.role === "admin" && !r.u.isPlatformAdmin)
      e.owners.push({ displayName: r.u.displayName, username: r.u.username, email: r.u.email, phone: r.u.phone, lastLoginAt: r.u.lastLoginAt?.toISOString() ?? null });
    out.set(r.orgId, e);
  }
  return out;
}

/**
 * Stop working in a business you opened (you can open it again any time). Refused when it is the
 * only business you can go to, or when nobody else there could manage it (add its owner first).
 */
export async function leaveBusiness(me: Actor, tenantId: number): Promise<{ entityId: number }> {
  const db = await getDb();
  const orgIds = (await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.tenantId, tenantId))).map((r) => r.id);
  if (!orgIds.length || !me.tenants.some((t) => t.id === tenantId)) throw new ApiError(409, "not_member", "You are not working in this business");
  const other = me.tenants.find((t) => t.id !== tenantId);
  if (!other) throw new ApiError(409, "last_business", "This is the only business you can open. Open or create another one first, so you have somewhere to go.");
  const managers = await db
    .select({ id: users.id })
    .from(userAccess)
    .innerJoin(users, eq(users.id, userAccess.userId))
    .innerJoin(roles, eq(roles.id, userAccess.roleId))
    .where(and(inArray(userAccess.orgId, orgIds), eq(userAccess.active, true), eq(users.active, true), eq(roles.code, "admin")));
  if (!managers.some((m) => m.id !== me.id))
    throw new ApiError(409, "no_owner", "Nobody else can manage this business yet. Add its owner first (Users, New user, role Owner), then leave.");
  await db.update(userAccess).set({ active: false, updatedBy: me.username }).where(and(eq(userAccess.userId, me.id), inArray(userAccess.orgId, orgIds)));
  const stay = me.tenant.id === tenantId ? other.entityId : me.orgId;
  await rememberEntity(stay);
  return { entityId: stay };
}

/**
 * Open a business to help its owner: the operator becomes an Administrator of its first entity
 * (visible to the owner on the Users screen, who can remove it) and this browser switches to it.
 */
export async function openBusiness(me: Actor, tenantId: number): Promise<{ entityId: number }> {
  const db = await getDb();
  const [org] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.tenantId, tenantId)).orderBy(asc(organizations.id)).limit(1);
  if (!org) throw new ApiError(404, "no_entity", "This business has no entity yet");
  await grantRole(db, me.id, org.id, "admin");
  await rememberEntity(org.id);
  return { entityId: org.id };
}
