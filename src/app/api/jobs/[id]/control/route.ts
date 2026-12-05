import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { controlJob } from "@/lib/jobs";

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  }

  const { id: idRaw } = await ctx.params;
  const id = Number(idRaw);
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  const action = body.action;

  if (!["pause", "resume", "stop", "start"].includes(action || "")) {
    return NextResponse.json({ error: "Ungültige Aktion" }, { status: 400 });
  }

  try {
    const job = await controlJob(
      id,
      action as "pause" | "resume" | "stop" | "start"
    );
    return NextResponse.json({ job });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Aktion fehlgeschlagen" },
      { status: 400 }
    );
  }
}
