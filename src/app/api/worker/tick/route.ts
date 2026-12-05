import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { runCheckBatch } from "@/lib/runner";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  }

  try {
    const result = await runCheckBatch(2);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Worker-Tick fehlgeschlagen",
      },
      { status: 500 }
    );
  }
}
