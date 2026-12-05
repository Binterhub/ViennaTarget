import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listResults } from "@/lib/jobs";

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  }

  const { id: idRaw } = await ctx.params;
  const id = Number(idRaw);
  const url = new URL(req.url);

  const rows = await listResults(id, {
    status: url.searchParams.get("status") || undefined,
    linkType: url.searchParams.get("linkType") || undefined,
    limit: Number(url.searchParams.get("limit") || 200),
    offset: Number(url.searchParams.get("offset") || 0),
  });

  return NextResponse.json({ results: rows });
}
