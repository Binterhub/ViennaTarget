import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isMockMode } from "@/lib/expertmed";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  return NextResponse.json({
    authenticated: true,
    // UI banner: prefer mock when forced/no key; live preview still sets mock=true on auth fallback
    mockMode: isMockMode() || process.env.EXPERTMED_USE_MOCK === "true",
  });
}
