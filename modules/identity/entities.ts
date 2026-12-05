import "server-only";
import { asc, inArray, sql } from "drizzle-orm";
import { getDb } from "@/modules/platform";
import { organizations } from "@/modules/platform/schema";
import type { EntityDTO } from "@/modules/platform/client";
import type { Actor } from "./auth";

/** The entities (temples) this person can work in, with their role and how many people use each. */
export async function listEntities(a: Actor): Promise<EntityDTO[]> {
  const db = await getDb();
  const ids = a.entities.map((e) => e.id);
  if (!ids.length) return [];
  const rows = await db
    .select({ o: organizations, n: sql<number>`(select count(*) from user_access ua where ua.org_id = "organizations"."id" and ua.active)` })
    .from(organizations)
    .where(inArray(organizations.id, ids))
    .orderBy(asc(organizations.id));
  return rows.map(({ o, n }) => {
    const e = a.entities.find((x) => x.id === o.id)!;
    return {
      id: o.id,
      name: o.name,
      nameLocal: o.nameLocal,
      orgType: o.orgType,
      role: e.role,
      canManageUsers: e.permissions.includes("users.manage"),
      userCount: Number(n),
      createdBy: o.createdBy,
      createdAt: o.createdAt.toISOString(),
    };
  });
}
