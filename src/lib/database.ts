import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { pgTable, text, integer, timestamp, boolean } from "drizzle-orm/pg-core";

const { Pool } = pg;

export const jobsTable = pgTable("jobs", {
  id: text("id").primaryKey(),
  category: text("category").notNull(),
  status: text("status").notNull().default("pending"),
  totalDomains: integer("total_domains").notNull().default(0),
  processedDomains: integer("processed_domains").notNull().default(0),
  verifiedCount: integer("verified_count").notNull().default(0),
  unverifiedCount: integer("unverified_count").notNull().default(0),
  errorCount: integer("error_count").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  completedAt: timestamp("completed_at"),
});

export const domainResultsTable = pgTable("domain_results", {
  id: text("id").primaryKey(),
  jobId: text("job_id")
    .notNull()
    .references(() => jobsTable.id, { onDelete: "cascade" }),
  domain: text("domain").notNull(),
  companyName: text("company_name"),
  verified: boolean("verified"),
  reason: text("reason"),
  status: text("status").notNull().default("pending"),
  errorMessage: text("error_message"),
  processedAt: timestamp("processed_at"),
});

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
export const isDatabaseConfigured = Boolean(databaseUrl);

export const pool = isDatabaseConfigured
  ? new Pool({ connectionString: databaseUrl })
  : null;
export const db = isDatabaseConfigured
  ? drizzle(pool!, { schema: { jobsTable, domainResultsTable } })
  : null;
