import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { estimateEta, getJob, getJobStats } from "@/lib/jobs";
import { db } from "@/db";
import { domainCircuits } from "@/db/schema";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  }

  const { id: idRaw } = await ctx.params;
  const id = Number(idRaw);
  if (!Number.isFinite(id)) {
    return NextResponse.json({ error: "Ungültige ID" }, { status: 400 });
  }

  const job = await getJob(id);
  if (!job) {
    return NextResponse.json({ error: "Nicht gefunden" }, { status: 404 });
  }

  const stats = await getJobStats(id);
  const etaSeconds = await estimateEta(job);
  const circuits = await db.select().from(domainCircuits);

  const activePauses = circuits.filter(
    (c) => c.state === "open" && c.cooldownUntil && c.cooldownUntil > new Date()
  );

  return NextResponse.json({
    job,
    stats,
    etaSeconds,
    activePauses,
  });
}
