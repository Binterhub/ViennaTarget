import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { createJobFromSelection, listJobs } from "@/lib/jobs";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  }
  const jobs = await listJobs();
  return NextResponse.json({ jobs });
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  }

  const body = await req.json();
  try {
    const result = await createJobFromSelection({
      name: body.name,
      filters: body.filters ?? {},
      linkTypes: body.linkTypes ?? [],
      confirm: Boolean(body.confirm),
    });
    return NextResponse.json({
      job: result.job,
      mock: result.mock,
      doctorCount: result.preview.doctorCount,
      totalUrls: result.preview.totalUrls,
      urlCounts: result.preview.urlCounts,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Job konnte nicht erstellt werden" },
      { status: 400 }
    );
  }
}
