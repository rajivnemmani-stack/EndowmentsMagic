import { boolean, index, integer, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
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
/**
 * Customer groups: an area or a kind of buyer ("Kukatpally shops", "Wholesale", "Resellers").
 * Each group can have its own selling prices (pricing), so a customer's rate follows their group.
 */
export const clientGroups = pgTable(
  "client_groups",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    name: text("name").notNull(),
    nameLocal: text("name_local"),
    notes: text("notes"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: text("created_by").notNull().default("system"),
    updatedBy: text("updated_by").notNull().default("system"),
  },
  (t) => [uniqueIndex("client_groups_org_name_uq").on(t.orgId, t.name)],
);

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
    /** price group (area / kind of buyer); null = standard prices */
    groupId: integer("group_id").references(() => clientGroups.id),
    /** sells our goods on to others and reports those sales (still owes us for what we sold them) */
    isReseller: boolean("is_reseller").notNull().default(false),
    /** agreed to get messages on WhatsApp (required before any automatic message) */
    whatsappOptIn: boolean("whatsapp_opt_in").notNull().default(false),
    /** no automatic payment reminders for this customer */
    remindersOff: boolean("reminders_off").notNull().default(false),
    notes: text("notes"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: text("created_by").notNull().default("system"),
    updatedBy: text("updated_by").notNull().default("system"),
  },
  (t) => [uniqueIndex("clients_org_name_uq").on(t.orgId, t.name), index("clients_org_phone_idx").on(t.orgId, t.phone)],
);
