import { and, desc, eq, sql as dsql } from "drizzle-orm";
import { db } from "@/db";
import {
  jobDoctors,
  linkChecks,
  validationJobs,
  type ValidationJob,
} from "@/db/schema";
import {
  extractUrlsForDoctor,
  previewSelection,
  type DoctorSearchFilters,
} from "@/lib/expertmed";
import { CHECKABLE_LINK_TYPES } from "@/lib/link-types";

export type CreateJobInput = {
  name?: string;
  filters: DoctorSearchFilters;
  linkTypes: string[];
  confirm: boolean;
};

export async function createJobFromSelection(input: CreateJobInput) {
  const linkTypes = input.linkTypes.filter((t) =>
    CHECKABLE_LINK_TYPES.some((c) => c.id === t)
  );
  if (!linkTypes.length) {
    throw new Error("Mindestens einen verfügbaren Linktyp wählen");
  }

  const preview = await previewSelection(input.filters, linkTypes);
  if (!preview.doctorCount) {
    throw new Error("Keine Ärzte für die gewählten Filter gefunden");
  }
  if (!preview.totalUrls) {
    throw new Error("Keine URLs für die gewählten Linktypen gefunden");
  }

  const jobName =
    input.name?.trim() ||
    `Prüfung ${new Date().toLocaleString("de-AT")} (${preview.doctorCount} Ärzte)`;

  const [job] = await db
    .insert(validationJobs)
    .values({
      name: jobName,
      status: input.confirm ? "running" : "confirming",
      filters: input.filters,
      linkTypes,
      doctorCount: preview.doctorCount,
      urlCount: preview.totalUrls,
      completedCount: 0,
      startedAt: input.confirm ? new Date() : null,
      updatedAt: new Date(),
    })
    .returning();

  for (const doctor of preview.doctors) {
    const urls = extractUrlsForDoctor(doctor, linkTypes);
    await db.insert(jobDoctors).values({
      jobId: job.id,
      evoid: doctor.evoid,
      title: doctor.title,
      firstname: doctor.firstname,
      lastname: doctor.lastname,
      city: doctor.city,
      specialization: doctor.specialization,
      additionalspecialization: doctor.additionalspecialization,
      rawUrls: urls,
    });

    const doctorName = [doctor.title, doctor.firstname, doctor.lastname]
      .filter(Boolean)
      .join(" ");

    for (const type of linkTypes) {
      const url = urls[type];
      if (!url) continue;
      await db.insert(linkChecks).values({
        jobId: job.id,
        evoid: doctor.evoid,
        doctorName,
        linkType: type as
          | "homepage"
          | "linkedin"
          | "researchgate"
          | "orcid"
          | "externalphoto"
          | "expertwitness",
        url,
        status: "pending",
      });
    }
  }

  return { job, preview, mock: preview.mock };
}

export async function listJobs() {
  return db.select().from(validationJobs).orderBy(desc(validationJobs.id));
}

export async function getJob(id: number) {
  const [job] = await db
    .select()
    .from(validationJobs)
    .where(eq(validationJobs.id, id))
    .limit(1);
  return job ?? null;
}

export async function controlJob(
  id: number,
  action: "pause" | "resume" | "stop" | "start"
) {
  const job = await getJob(id);
  if (!job) throw new Error("Job nicht gefunden");

  let next: ValidationJob["status"] | null = null;
  if (action === "pause" && job.status === "running") next = "paused";
  if (action === "resume" && (job.status === "paused" || job.status === "confirming")) {
    next = "running";
  }
  if (action === "start" && (job.status === "confirming" || job.status === "paused")) {
    next = "running";
  }
  if (action === "stop" && ["running", "paused", "confirming"].includes(job.status)) {
    next = "stopped";
  }
  if (!next) {
    throw new Error(`Aktion ${action} für Status ${job.status} nicht erlaubt`);
  }

  const [updated] = await db
    .update(validationJobs)
    .set({
      status: next,
      updatedAt: new Date(),
      startedAt: job.startedAt ?? (next === "running" ? new Date() : job.startedAt),
      finishedAt: next === "stopped" ? new Date() : job.finishedAt,
    })
    .where(eq(validationJobs.id, id))
    .returning();

  return updated;
}

export async function getJobStats(jobId: number) {
  const byStatus = await db
    .select({
      status: linkChecks.status,
      count: dsql<number>`count(*)::int`,
    })
    .from(linkChecks)
    .where(eq(linkChecks.jobId, jobId))
    .groupBy(linkChecks.status);

  const byType = await db
    .select({
      linkType: linkChecks.linkType,
      status: linkChecks.status,
      count: dsql<number>`count(*)::int`,
    })
    .from(linkChecks)
    .where(eq(linkChecks.jobId, jobId))
    .groupBy(linkChecks.linkType, linkChecks.status);

  const pending = byStatus.find((s) => s.status === "pending")?.count ?? 0;
  const done = byStatus
    .filter((s) => s.status !== "pending")
    .reduce((a, b) => a + b.count, 0);

  return { byStatus, byType, pending, done };
}

export async function listResults(
  jobId: number,
  opts: { status?: string; linkType?: string; limit?: number; offset?: number }
) {
  const conditions = [eq(linkChecks.jobId, jobId)];
  if (opts.status) {
    conditions.push(
      eq(
        linkChecks.status,
        opts.status as
          | "pending"
          | "ok"
          | "redirected"
          | "broken"
          | "blocked"
          | "temporary"
          | "missing"
          | "captcha"
          | "invalid_content"
      )
    );
  }
  if (opts.linkType) {
    conditions.push(
      eq(
        linkChecks.linkType,
        opts.linkType as
          | "homepage"
          | "linkedin"
          | "researchgate"
          | "orcid"
          | "externalphoto"
          | "expertwitness"
          | "wikipedia"
          | "cv"
      )
    );
  }

  const rows = await db
    .select()
    .from(linkChecks)
    .where(and(...conditions))
    .orderBy(desc(linkChecks.id))
    .limit(Math.min(opts.limit ?? 200, 1000))
    .offset(opts.offset ?? 0);

  return rows;
}

export async function estimateEta(job: ValidationJob) {
  if (!job.startedAt || job.status !== "running") return null;
  const done = job.completedCount || 0;
  if (done < 3) return null;
  const elapsedMs = Date.now() - new Date(job.startedAt).getTime();
  const perItem = elapsedMs / done;
  const remaining = Math.max(0, job.urlCount - done);
  return Math.round((remaining * perItem) / 1000);
}
