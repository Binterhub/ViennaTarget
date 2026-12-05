import { NextResponse } from "next/server";
import {
  checkPassword,
  createSessionToken,
  isAuthConfigured,
  setSessionCookie,
} from "@/lib/auth";

export async function POST(req: Request) {
  if (!isAuthConfigured()) {
    return NextResponse.json(
      { error: "APP_PASSWORD und SESSION_SECRET müssen gesetzt sein" },
      { status: 503 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as { password?: string };
  try {
    if (!body.password || !checkPassword(body.password)) {
      return NextResponse.json(
        { error: "Ungültiges Passwort" },
        { status: 401 }
      );
    }
    const token = await createSessionToken();
    await setSessionCookie(token);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: "Authentifizierung ist nicht konfiguriert" },
      { status: 503 }
    );
  }
}
