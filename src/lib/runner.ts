import { eq, sql as dsql } from "drizzle-orm";
import { db, sql } from "@/db";
import { domainCircuits, linkChecks, validationJobs } from "@/db/schema";
import { checkUrl } from "@/worker/checker";
import { domainFromUrl, waitForBudget } from "@/worker/rate-limit";

const WORKER_ID = `inproc-${process.pid}`;
const BATCH_SIZE = Number(process.env.WORKER_BATCH_SIZE || 3);
const MAX_ATTEMPTS = Number(process.env.CHECK_MAX_ATTEMPTS || 3);
const CIRCUIT_THRESHOLD = Number(process.env.CIRCUIT_FAILURE_THRESHOLD || 5);
const CIRCUIT_COOLDOWN_MS = Number(process.env.CIRCUIT_COOLDOWN_MS || 60_000);

async function refreshJobProgress(jobId: number) {
  const [stats] = await db
    .select({
      total: dsql<number>`count(*)::int`,
      done: dsql<number>`count(*) filter (where ${linkChecks.status} <> 'pending')::int`,
    })
    .from(linkChecks)
    .where(eq(linkChecks.jobId, jobId));

  const completed = stats?.done ?? 0;
  const total = stats?.total ?? 0;
  const remaining = total - completed;

  await db
    .update(validationJobs)
    .set({
      completedCount: completed,
      urlCount: total,
      updatedAt: new Date(),
      ...(remaining === 0
        ? { status: "completed" as const, finishedAt: new Date() }
        : {}),
    })
    .where(eq(validationJobs.id, jobId));
}

async function getCircuit(domain: string) {
  const [row] = await db
    .select()
    .from(domainCircuits)
    .where(eq(domainCircuits.domain, domain))
    .limit(1);
  return row ?? null;
}

async function openCircuit(domain: string, cooldownMs: number) {
  await db
    .insert(domainCircuits)
    .values({
      domain,
      state: "open",
      consecutiveFailures: CIRCUIT_THRESHOLD,
      cooldownUntil: new Date(Date.now() + cooldownMs),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: domainCircuits.domain,
      set: {
        state: "open",
        consecutiveFailures: CIRCUIT_THRESHOLD,
        cooldownUntil: new Date(Date.now() + cooldownMs),
        updatedAt: new Date(),
      },
    });
}

async function recordSuccess(domain: string) {
  await db
    .insert(domainCircuits)
    .values({
      domain,
      state: "closed",
      consecutiveFailures: 0,
      cooldownUntil: null,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: domainCircuits.domain,
      set: {
        state: "closed",
        consecutiveFailures: 0,
        cooldownUntil: null,
        updatedAt: new Date(),
      },
    });
}

async function recordFailure(domain: string, retryAfterMs?: number) {
  const current = await getCircuit(domain);
  const failures = (current?.consecutiveFailures ?? 0) + 1;
  if (failures >= CIRCUIT_THRESHOLD) {
    await openCircuit(domain, retryAfterMs ?? CIRCUIT_COOLDOWN_MS);
    return;
  }
  await db
    .insert(domainCircuits)
    .values({
      domain,
      state: "closed",
      consecutiveFailures: failures,
      cooldownUntil: null,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: domainCircuits.domain,
      set: {
        consecutiveFailures: failures,
        updatedAt: new Date(),
      },
    });
}

type Claimed = {
  id: number;
  job_id: number;
  url: string;
  link_type: string;
  attempts: number;
};

async function claimBatch(): Promise<Claimed[]> {
  return sql.begin(async (tx) => {
    const rows = await tx<Claimed[]>`
      SELECT lc.id, lc.job_id, lc.url, lc.link_type, lc.attempts
      FROM link_checks lc
      INNER JOIN validation_jobs vj ON vj.id = lc.job_id
      WHERE vj.status = 'running'
        AND lc.status = 'pending'
        AND (lc.next_attempt_at IS NULL OR lc.next_attempt_at <= NOW())
        AND (lc.locked_at IS NULL OR lc.locked_at < NOW() - INTERVAL '2 minutes')
      ORDER BY lc.id
      FOR UPDATE OF lc SKIP LOCKED
      LIMIT ${BATCH_SIZE}
    `;
    if (!rows.length) return [] as Claimed[];
    const ids = rows.map((r) => r.id);
    await tx`
      UPDATE link_checks
      SET locked_at = NOW(), locked_by = ${WORKER_ID}
      WHERE id IN ${tx(ids)}
    `;
    return [...rows] as Claimed[];
  });
}

async function processOne(row: Claimed) {
  const domain = domainFromUrl(row.url);
  const circuit = await getCircuit(domain);
  if (circuit?.state === "open" && circuit.cooldownUntil && circuit.cooldownUntil > new Date()) {
    await db
      .update(linkChecks)
      .set({
        nextAttemptAt: circuit.cooldownUntil,
        lockedAt: null,
        lockedBy: null,
      })
      .where(eq(linkChecks.id, row.id));
    return;
  }

  await waitForBudget(row.link_type, domain);
  const result = await checkUrl(row.url, row.link_type);
  const attempts = row.attempts + 1;
  const retryable =
    (result.status === "temporary" || result.status === "blocked") &&
    attempts < MAX_ATTEMPTS;

  if (retryable) {
    await recordFailure(domain, result.retryAfterMs);
    await db
      .update(linkChecks)
      .set({
        attempts,
        nextAttemptAt: new Date(Date.now() + (result.retryAfterMs ?? 10_000)),
        normalizedError: result.normalizedError,
        httpCode: result.httpCode,
        redirectChain: result.redirectChain,
        mime: result.mime,
        lockedAt: null,
        lockedBy: null,
      })
      .where(eq(linkChecks.id, row.id));
  } else {
    if (result.status === "ok" || result.status === "redirected") {
      await recordSuccess(domain);
    } else if (
      result.status === "temporary" ||
      result.status === "blocked" ||
      result.status === "captcha"
    ) {
      await recordFailure(domain, result.retryAfterMs ?? CIRCUIT_COOLDOWN_MS);
    }
    await db
      .update(linkChecks)
      .set({
        status: result.status,
        attempts,
        httpCode: result.httpCode,
        normalizedError: result.normalizedError,
        redirectChain: result.redirectChain,
        mime: result.mime,
        checkedAt: new Date(),
        lockedAt: null,
        lockedBy: null,
        nextAttemptAt: null,
      })
      .where(eq(linkChecks.id, row.id));
  }

  await refreshJobProgress(row.job_id);
}

export async function runCheckBatch(maxBatches = 1) {
  let processed = 0;
  for (let i = 0; i < maxBatches; i++) {
    const batch = await claimBatch();
    if (!batch.length) break;
    for (const row of batch) {
      await processOne(row);
      processed += 1;
    }
  }
  return { processed };
}
