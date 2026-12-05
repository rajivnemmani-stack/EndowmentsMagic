import "server-only";
import { onEvent as finance } from "@/modules/finance";
import type { Tx } from "@/modules/platform";
import type { DomainEvent, EventContext } from "@/modules/platform/client";

/**
 * In-process event bus. Subscribers run inside the publisher's transaction, so the operation and
 * every reaction commit or roll back together. Add a subscriber here (open/closed: publishers
 * never change).
 */
const SUBSCRIBERS: readonly ((tx: Tx, ctx: EventContext, e: DomainEvent) => Promise<void>)[] = [finance];

export async function publish(tx: Tx, ctx: EventContext, event: DomainEvent): Promise<void> {
  for (const subscriber of SUBSCRIBERS) await subscriber(tx, ctx, event);
}

