import "server-only";
import { and, count, desc, eq, inArray, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { ApiError, getDb, replayable } from "@/modules/platform";
import { organizations } from "@/modules/platform/schema";
import { actorIn, businessKind, type Actor } from "@/modules/identity";
import type { Permission } from "@/modules/identity/client";
import { approvalEvents, approvalRequests } from "./schema";
import type { ApprovalDTO, ApprovalOperation, ApprovalStatus, ApprovalSummaryDTO, PendingApproval, Snapshot, SnapshotRows } from "./types";

/**
 * Maker–checker workflow.
 *
 *  - A business module never knows about approvals. The composition root (app/api/_approvals.ts)
 *    describes each controlled change as an Action: how to describe it and how to apply it, using
 *    the owning module's own functions — so every table keeps one writer and every rule still runs.
 *  - Maker: the change is stored as a pending request (payload + "before" picture); nothing changes.
 *  - Final authority (`approvals.decide`: the Executive Officer, and the Administrator as super user): approves → the change is applied
 *    in the request's entity; rejects → nothing changes. Nobody decides their own request.
 *  - The authority's own changes take effect at once and are recorded as approved (full audit).
 *  - On approval the record is described again; if it changed since the request, the request fails
 *    ("changed in between") rather than overwrite someone else's work.
 */

const DECIDE: Permission = "approvals.decide";
const VIEW_ALL: Permission = "approvals.view";
/** in a business without the approvals module, the owner (who manages its people) has the final say */
const OWNER: Permission = "users.manage";
/** an approval interrupted by a crash is released after this long */
const STALE_APPLYING_MS = 5 * 60_000;

export interface Described {
  title: string;
  /** the record it changes ("item:12"); null for something new */
  ref: string | null;
  before: Snapshot | null;
  after: Snapshot | null;
}

/** A controlled change. `P` is the validated input. */
export interface Action<P = unknown> {
  readonly code: string;
  readonly operation: ApprovalOperation;
  /** the maker needs this permission (in the request's entity, also when it is approved) */
  readonly permission: Permission;
  readonly reasonRequired: boolean;
  parse(raw: unknown): P;
  describe(me: Actor, p: P): Promise<Described>;
  apply(me: Actor, p: P): Promise<unknown>;
  /** false = no approval needed right now (e.g. the record is still a draft) */
  needed(me: Actor, p: P): Promise<boolean>;
  /**
   * Asks the owner even in a business without the approvals module (where every other change
   * applies at once): e.g. stock a shop's staff mark as damaged.
   */
  readonly ownerAsks: boolean;
}

export function defineAction<P>(d: {
  code: string;
  operation: ApprovalOperation;
  permission: Permission;
  schema: z.ZodType<P>;
  reasonRequired?: boolean;
  describe: (me: Actor, p: P) => Promise<Described>;
  apply: (me: Actor, p: P) => Promise<unknown>;
  needed?: (me: Actor, p: P) => Promise<boolean>;
  ownerAsks?: boolean;
}): Action<P> {
  return {
    code: d.code,
    operation: d.operation,
    permission: d.permission,
    reasonRequired: d.reasonRequired ?? false,
    parse: (raw) => d.schema.parse(raw),
    describe: d.describe,
    apply: d.apply,
    needed: d.needed ?? (async () => true),
    ownerAsks: d.ownerAsks ?? false,
  };
}

/** Every action, by code (approval replays a stored request through its action). */
export type ActionRegistry = ReadonlyMap<string, Action<never>>;
export const registry = (actions: Action<never>[]): ActionRegistry => new Map(actions.map((a) => [a.code, a]));

const roleIn = (me: Actor, orgId: number) => me.entities.find((e) => e.id === orgId)?.role ?? me.role.name;
const canIn = (me: Actor, orgId: number, p: Permission) => me.entities.some((e) => e.id === orgId && e.permissions.includes(p));
const entitiesWhere = (me: Actor, p: Permission) => me.entities.filter((e) => e.permissions.includes(p)).map((e) => e.id);
const approvalsOn = (me: Actor) => me.tenant.modules.includes("approvals");
/**
 * A shop's owner deciding in their own shop: only the entity being worked in, and only when that
 * business has no approvals module (its modules are the ones known here). Anywhere else, only the
 * final authority decides.
 */
const ownerHere = (me: Actor, orgId: number) => orgId === me.orgId && businessKind(me.tenant.modules) === "trade" && !approvalsOn(me) && canIn(me, orgId, OWNER);
/** who decides: the final authority, or (a shop) its owner */
const decidesIn = (me: Actor, orgId: number) => canIn(me, orgId, DECIDE) || ownerHere(me, orgId);
const entitiesDeciding = (me: Actor) => me.entities.filter((e) => decidesIn(me, e.id)).map((e) => e.id);
const isUniqueViolation = (e: unknown): boolean =>
  !!e && typeof e === "object" && ((e as { code?: string }).code === "23505" || isUniqueViolation((e as { cause?: unknown }).cause));
const reasonText = (r: string | null | undefined) => r?.trim().slice(0, 500) || null;
const asRows = (s: Snapshot | null): SnapshotRows | null => (s ? Object.entries(s) : null);

/**
 * Route entry point for a controlled change. Returns the change's own result when it took effect
 * (authority, or no approval needed), or a 202 response when it was sent for approval.
 */
export async function submit<P>(me: Actor, action: Action<P>, payload: P, opts: { reason?: string | null; key?: string | null } = {}): Promise<unknown> {
  const reason = reasonText(opts.reason);
  if (action.reasonRequired && (!reason || reason.length < 3)) throw new ApiError(400, "reason_required", "Please give a reason for this change");
  if (!(await action.needed(me, payload))) return action.apply(me, payload);
  const out = await replayable(me, opts.key ?? null, `approval:${action.code}`, async () => {
    const described = await action.describe(me, payload);
    if (described.ref) await assertNoOpenRequest(me, described.ref);
    // the final authority's own changes, and every change in a business without approvals, apply at once (still recorded)
    if (decidesIn(me, me.orgId) || (!approvalsOn(me) && !action.ownerAsks)) {
      const result = await action.apply(me, payload);
      await record(me, action, payload, described, reason, "approved");
      return { done: true as const, result };
    }
    const id = await record(me, action, payload, described, reason, "pending");
    const body: PendingApproval = {
      pending: true,
      requestId: id,
      message: approvalsOn(me) ? `Sent to the Executive Officer for approval (request #${id}). It takes effect once approved.` : `Sent to the owner for approval (request #${id}). It takes effect once they approve.`,
    };
    return { done: false as const, body };
  });
  return out.done ? out.result : Response.json(out.body, { status: 202 });
}

async function assertNoOpenRequest(me: Actor, ref: string) {
  const orgId = me.orgId;
  const db = await getDb();
  const [open] = await db
    .select({ id: approvalRequests.id })
    .from(approvalRequests)
    .where(and(eq(approvalRequests.orgId, orgId), eq(approvalRequests.ref, ref), inArray(approvalRequests.status, ["pending", "applying"])));
  if (open && !approvalsOn(me)) throw new ApiError(409, "approval_open", "This is already waiting for the owner's OK.");
  if (open) throw new ApiError(409, "approval_open", `A change to this record is already waiting for approval (request #${open.id}). Wait for the decision, or withdraw it first.`);
}

async function record<P>(me: Actor, action: Action<P>, payload: P, d: Described, reason: string | null, status: "pending" | "approved"): Promise<number> {
  const db = await getDb();
  const byRole = roleIn(me, me.orgId);
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(approvalRequests)
        .values({
          orgId: me.orgId,
          action: action.code,
          operation: action.operation,
          ref: d.ref,
          title: d.title,
          reason,
          payload: payload as object,
          before: asRows(d.before),
          after: asRows(d.after),
          status,
          requestedBy: me.id,
          requestedByName: me.displayName,
          ...(status === "approved" ? { decidedBy: me.id, decidedByName: me.displayName, decidedAt: new Date(), decisionNote: "Made by the final authority — took effect at once", requesterSeenAt: new Date() } : {}),
        })
        .returning({ id: approvalRequests.id });
      await tx.insert(approvalEvents).values([
        { requestId: row.id, step: "submitted", byUser: me.id, byName: me.displayName, byRole, note: reason },
        ...(status === "approved" ? [{ requestId: row.id, step: "approved" as const, byUser: me.id, byName: me.displayName, byRole, note: "Own authority" }] : []),
      ]);
      return row.id;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, "approval_open", "A change to this record is already waiting for approval");
    throw e;
  }
}

/** Approve (apply the change) or reject a pending request. Final authority only; never one's own. */
export async function decide(me: Actor, id: number, approve: boolean, note: string | null, actions: ActionRegistry): Promise<ApprovalDTO> {
  const db = await getDb();
  const [req] = await db.select().from(approvalRequests).where(eq(approvalRequests.id, id));
  if (!req || !me.entities.some((e) => e.id === req.orgId)) throw new ApiError(404, "not_found", "Request not found");
  if (!decidesIn(me, req.orgId)) throw new ApiError(403, "forbidden", approvalsOn(me) ? "Only the final authority (Executive Officer) can decide" : "Only the owner can decide");
  if (req.requestedBy === me.id) throw new ApiError(403, "own_request", "You can't decide your own request");
  const text = reasonText(note);
  const byRole = roleIn(me, req.orgId);
  const event = (step: "approved" | "rejected" | "failed", n: string | null) => ({ requestId: id, step, byUser: me.id, byName: me.displayName, byRole, note: n });
  const decided = { decidedBy: me.id, decidedByName: me.displayName, decidedAt: new Date(), decisionNote: text };

  if (!approve) {
    // a shop's owner just says Not OK; with approvals in use, the reason is part of the record
    if (!ownerHere(me, req.orgId) && (!text || text.length < 3)) throw new ApiError(400, "note_required", "Please say why it is rejected");
    await db.transaction(async (tx) => {
      const [row] = await tx.update(approvalRequests).set({ status: "rejected", ...decided }).where(and(eq(approvalRequests.id, id), eq(approvalRequests.status, "pending"))).returning({ id: approvalRequests.id });
      if (!row) throw new ApiError(409, "decided", "This request has already been decided");
      await tx.insert(approvalEvents).values(event("rejected", text));
    });
    return getRequest(me, id);
  }

  // claim it (a second click / a second approver gets "already decided"); a crashed claim is released after a while
  const [claimed] = await db
    .update(approvalRequests)
    .set({ status: "applying", ...decided })
    .where(
      and(
        eq(approvalRequests.id, id),
        or(eq(approvalRequests.status, "pending"), and(eq(approvalRequests.status, "applying"), lt(approvalRequests.decidedAt, new Date(Date.now() - STALE_APPLYING_MS)))),
      ),
    )
    .returning({ id: approvalRequests.id });
  if (!claimed) throw new ApiError(409, "decided", "This request has already been decided");

  try {
    const action = actions.get(req.action);
    if (!action) throw new ApiError(422, "unknown_action", "This kind of change is no longer supported");
    const actor = actorIn(me, req.orgId);
    const payload = action.parse(req.payload);
    const now = await action.describe(actor, payload);
    if (JSON.stringify(asRows(now.before)) !== JSON.stringify(req.before))
      throw new ApiError(409, "changed", "The record was changed after this request was made. Ask for a fresh request.");
    await action.apply(actor, payload);
    await db.transaction(async (tx) => {
      await tx.update(approvalRequests).set({ status: "approved" }).where(eq(approvalRequests.id, id));
      await tx.insert(approvalEvents).values(event("approved", text));
    });
  } catch (e) {
    if (!(e instanceof ApiError) || e.status >= 500) {
      await db.update(approvalRequests).set({ status: "pending", decidedBy: null, decidedByName: null, decidedAt: null, decisionNote: null }).where(eq(approvalRequests.id, id));
      throw e;
    }
    // the change's own rules refused it now: close the request and tell the maker why
    await db.transaction(async (tx) => {
      await tx.update(approvalRequests).set({ status: "failed", error: e.message }).where(eq(approvalRequests.id, id));
      await tx.insert(approvalEvents).values(event("failed", e.message));
    });
  }
  return getRequest(me, id);
}

/** The maker takes back a request that is still waiting. */
export async function withdraw(me: Actor, id: number): Promise<ApprovalDTO> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(approvalRequests)
      .set({ status: "withdrawn", requesterSeenAt: new Date() })
      .where(and(eq(approvalRequests.id, id), eq(approvalRequests.requestedBy, me.id), eq(approvalRequests.status, "pending")))
      .returning({ id: approvalRequests.id });
    if (!row) throw new ApiError(409, "not_pending", "Only your own waiting requests can be withdrawn");
    await tx.insert(approvalEvents).values({ requestId: id, step: "withdrawn", byUser: me.id, byName: me.displayName, byRole: roleIn(me, me.orgId), note: null });
  });
  return getRequest(me, id);
}

export type Box = "todo" | "mine" | "all";

/**
 * todo = waiting for my decision (every entity where I am the authority, not my own requests);
 * mine = my requests; all = every request in entities where I may see the audit trail.
 */
export async function listRequests(me: Actor, box: Box, o: { status?: ApprovalStatus; limit?: number } = {}): Promise<ApprovalDTO[]> {
  const db = await getDb();
  const where =
    box === "todo"
      ? and(inArray(approvalRequests.orgId, nonEmpty(entitiesDeciding(me))), eq(approvalRequests.status, "pending"), ne(approvalRequests.requestedBy, me.id))
      : box === "mine"
        ? and(eq(approvalRequests.requestedBy, me.id), o.status ? eq(approvalRequests.status, o.status) : undefined)
        : and(inArray(approvalRequests.orgId, nonEmpty([...entitiesWhere(me, VIEW_ALL), ...entitiesDeciding(me)])), o.status ? eq(approvalRequests.status, o.status) : undefined);
  const rows = await db
    .select({ r: approvalRequests, entityName: organizations.name })
    .from(approvalRequests)
    .innerJoin(organizations, eq(organizations.id, approvalRequests.orgId))
    .where(where)
    .orderBy(box === "todo" ? approvalRequests.id : desc(approvalRequests.id))
    .limit(Math.min(o.limit ?? 100, 500));
  return toDTOs(rows);
}

/** One request, if this person may see it (requester, authority or auditor of its entity). */
export async function getRequest(me: Actor, id: number): Promise<ApprovalDTO> {
  const db = await getDb();
  const rows = await db
    .select({ r: approvalRequests, entityName: organizations.name })
    .from(approvalRequests)
    .innerJoin(organizations, eq(organizations.id, approvalRequests.orgId))
    .where(eq(approvalRequests.id, id));
  const r = rows[0]?.r;
  if (!r || (r.requestedBy !== me.id && !decidesIn(me, r.orgId) && !canIn(me, r.orgId, VIEW_ALL))) throw new ApiError(404, "not_found", "Request not found");
  return (await toDTOs(rows))[0];
}

/** The bell: requests waiting for me, and news about my own requests. */
export async function approvalSummary(me: Actor): Promise<ApprovalSummaryDTO> {
  const db = await getDb();
  const decideIn = entitiesDeciding(me);
  const todo = and(inArray(approvalRequests.orgId, nonEmpty(decideIn)), eq(approvalRequests.status, "pending"), ne(approvalRequests.requestedBy, me.id));
  const mine = eq(approvalRequests.requestedBy, me.id);
  const items = (where: ReturnType<typeof and>, answersFirst: boolean) =>
    db
      .select({ id: approvalRequests.id, title: approvalRequests.title, entityName: organizations.name, requestedByName: approvalRequests.requestedByName, requestedAt: approvalRequests.requestedAt, status: approvalRequests.status })
      .from(approvalRequests)
      .innerJoin(organizations, eq(organizations.id, approvalRequests.orgId))
      .where(where)
      // for the maker, answers first (they are the news; waiting ones mustn't push them off the list)
      .orderBy(...(answersFirst ? [sql`case when ${approvalRequests.status} in ('pending', 'applying') then 1 else 0 end`] : []), desc(approvalRequests.id))
      .limit(5);
  const myUnseen = and(mine, isNull(approvalRequests.requesterSeenAt));
  const [[toDecide], [decided], [waiting], latest, mineOwn] = await Promise.all([
    db.select({ n: count() }).from(approvalRequests).where(todo),
    db.select({ n: count() }).from(approvalRequests).where(and(mine, notInArray(approvalRequests.status, ["pending", "applying"]), isNull(approvalRequests.requesterSeenAt))),
    db.select({ n: count() }).from(approvalRequests).where(and(mine, inArray(approvalRequests.status, ["pending", "applying"]))),
    decideIn.length ? items(todo, false) : items(myUnseen, true),
    // the same list as latest when they decide nowhere: not queried twice
    decideIn.length ? items(myUnseen, true) : null,
  ]);
  const iso = (l: (typeof latest)[number]) => ({ ...l, requestedAt: l.requestedAt.toISOString() });
  return { toDecide: toDecide.n, decided: decided.n, waiting: waiting.n, latest: latest.map(iso), mine: (mineOwn ?? latest).map(iso) };
}

/** The maker has seen the decisions on their requests: all of them, or only those shown (the bell lists a few). */
export async function markSeen(me: Actor, ids?: number[]): Promise<void> {
  if (ids && !ids.length) return;
  const db = await getDb();
  await db
    .update(approvalRequests)
    .set({ requesterSeenAt: sql`now()` })
    .where(
      and(
        eq(approvalRequests.requestedBy, me.id),
        isNull(approvalRequests.requesterSeenAt),
        notInArray(approvalRequests.status, ["pending", "applying"]),
        ids ? inArray(approvalRequests.id, ids) : undefined,
      ),
    );
}

/** `in ()` is invalid SQL; -1 matches nothing. */
const nonEmpty = (ids: number[]) => (ids.length ? ids : [-1]);

async function toDTOs(rows: { r: typeof approvalRequests.$inferSelect; entityName: string }[]): Promise<ApprovalDTO[]> {
  if (!rows.length) return [];
  const db = await getDb();
  const ids = rows.map((x) => x.r.id);
  const refs = rows.filter((x) => x.r.ref).map((x) => x.r.ref!);
  const [events, related] = await Promise.all([
    db.select().from(approvalEvents).where(inArray(approvalEvents.requestId, ids)).orderBy(approvalEvents.id),
    refs.length
      ? db
          .select()
          .from(approvalRequests)
          .where(and(inArray(approvalRequests.ref, [...new Set(refs)]), inArray(approvalRequests.orgId, [...new Set(rows.map((x) => x.r.orgId))])))
          .orderBy(desc(approvalRequests.id))
      : Promise.resolve([]),
  ]);
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  return rows.map(({ r, entityName }) => ({
    id: r.id,
    entityId: r.orgId,
    entityName,
    action: r.action,
    operation: r.operation,
    ref: r.ref,
    title: r.title,
    reason: r.reason,
    before: r.before,
    after: r.after,
    status: r.status,
    requestedBy: r.requestedBy,
    requestedByName: r.requestedByName,
    requestedAt: r.requestedAt.toISOString(),
    decidedByName: r.decidedByName,
    decidedAt: iso(r.decidedAt),
    decisionNote: r.decisionNote,
    error: r.error,
    events: events.filter((e) => e.requestId === r.id).map((e) => ({ step: e.step, byName: e.byName, byRole: e.byRole, note: e.note, at: e.at.toISOString() })),
    earlier: related
      .filter((x) => x.ref === r.ref && x.orgId === r.orgId && x.id < r.id)
      .slice(0, 10)
      .map((x) => ({ id: x.id, title: x.title, status: x.status, requestedByName: x.requestedByName, requestedAt: x.requestedAt.toISOString(), decidedByName: x.decidedByName, decidedAt: iso(x.decidedAt), decisionNote: x.decisionNote })),
  }));
}
