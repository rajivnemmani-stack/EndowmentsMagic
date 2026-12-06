import { boolean, integer, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";

// ---------------- procurement ----------------
export const suppliers = pgTable(
  "suppliers",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    name: text("name").notNull(),
    contactPerson: text("contact_person"),
    /** WhatsApp / mobile number; orders are sent here */
    phone: varchar("phone", { length: 20 }),
    email: text("email"),
    address: text("address"),
    gstin: varchar("gstin", { length: 15 }),
    notes: text("notes"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** audit: username who created it ("system" = seeded) */
    createdBy: text("created_by").notNull().default("system"),
    /** audit: username who last changed it */
    updatedBy: text("updated_by").notNull().default("system"),
  },
  (t) => [uniqueIndex("suppliers_org_name_uq").on(t.orgId, t.name)],
);

// ---------------- receivables ----------------
/** Clients: who owes us (bulk prasadam orders, hall bookings, sponsors…). Never deleted — deactivate. */
export const clients = pgTable(
  "clients",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    name: text("name").notNull(),
    contactPerson: text("contact_person"),
    phone: varchar("phone", { length: 20 }),
    email: text("email"),
    address: text("address"),
    gstin: varchar("gstin", { length: 15 }),
    pan: varchar("pan", { length: 10 }),
    /** usual days to pay (suggests the due date of a new bill) */
    creditDays: integer("credit_days").notNull().default(30),
    notes: text("notes"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: text("created_by").notNull().default("system"),
    updatedBy: text("updated_by").notNull().default("system"),
  },
  (t) => [uniqueIndex("clients_org_name_uq").on(t.orgId, t.name)],
);
