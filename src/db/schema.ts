import {
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const jobStatusEnum = pgEnum("job_status", [
  "draft",
  "confirming",
  "running",
  "paused",
  "stopped",
  "completed",
  "failed",
]);

export const linkTypeEnum = pgEnum("link_type", [
  "homepage",
  "linkedin",
  "researchgate",
  "orcid",
  "externalphoto",
  "expertwitness",
  "wikipedia",
  "cv",
]);

export const checkStatusEnum = pgEnum("check_status", [
  "pending",
  "ok",
  "redirected",
  "broken",
  "blocked",
  "temporary",
  "missing",
  "captcha",
  "invalid_content",
]);

export const circuitStateEnum = pgEnum("circuit_state", [
  "closed",
  "open",
  "half_open",
]);

export const validationJobs = pgTable("validation_jobs", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  status: jobStatusEnum("status").notNull().default("draft"),
  filters: jsonb("filters").notNull().$type<Record<string, unknown>>(),
  linkTypes: jsonb("link_types").notNull().$type<string[]>(),
  doctorCount: integer("doctor_count").notNull().default(0),
  urlCount: integer("url_count").notNull().default(0),
  completedCount: integer("completed_count").notNull().default(0),
  errorMessage: text("error_message"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const jobDoctors = pgTable(
  "job_doctors",
  {
    id: serial("id").primaryKey(),
    jobId: integer("job_id")
      .notNull()
      .references(() => validationJobs.id, { onDelete: "cascade" }),
    evoid: integer("evoid").notNull(),
    title: text("title"),
    firstname: text("firstname"),
    lastname: text("lastname"),
    city: text("city"),
    specialization: text("specialization"),
    additionalspecialization: text("additionalspecialization"),
    rawUrls: jsonb("raw_urls").notNull().$type<Record<string, string | null>>(),
  },
  (t) => [
    index("job_doctors_job_id_idx").on(t.jobId),
    uniqueIndex("job_doctors_job_evoid_uidx").on(t.jobId, t.evoid),
  ]
);

export const linkChecks = pgTable(
  "link_checks",
  {
    id: serial("id").primaryKey(),
    jobId: integer("job_id")
      .notNull()
      .references(() => validationJobs.id, { onDelete: "cascade" }),
    evoid: integer("evoid").notNull(),
    doctorName: text("doctor_name"),
    linkType: linkTypeEnum("link_type").notNull(),
    url: text("url").notNull(),
    status: checkStatusEnum("status").notNull().default("pending"),
    httpCode: integer("http_code"),
    normalizedError: text("normalized_error"),
    redirectChain: jsonb("redirect_chain").$type<string[] | null>(),
    mime: text("mime"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedBy: text("locked_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("link_checks_job_status_idx").on(t.jobId, t.status),
    index("link_checks_pending_idx").on(t.status, t.nextAttemptAt),
    index("link_checks_job_type_idx").on(t.jobId, t.linkType),
  ]
);

export const domainCircuits = pgTable("domain_circuits", {
  domain: text("domain").primaryKey(),
  state: circuitStateEnum("state").notNull().default("closed"),
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  cooldownUntil: timestamp("cooldown_until", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ValidationJob = typeof validationJobs.$inferSelect;
export type JobDoctor = typeof jobDoctors.$inferSelect;
export type LinkCheck = typeof linkChecks.$inferSelect;
