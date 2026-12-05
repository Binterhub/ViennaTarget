import { NextResponse } from "next/server";
import {
  checkPassword,
  createSessionToken,
  isAuthConfigured,
  setSessionCookie,
} from "@/lib/auth";
import {
  assertLoginAllowed,
  getClientKey,
  recordLoginFailure,
  recordLoginSuccess,
} from "@/lib/login-rate-limit";

export async function POST(req: Request) {
  if (!isAuthConfigured()) {
    return NextResponse.json(
      { error: "APP_PASSWORD und SESSION_SECRET müssen gesetzt sein" },
      { status: 503 }
    );
  }

  const clientKey = getClientKey(req);
  const gate = assertLoginAllowed(clientKey);
  if (!gate.ok) {
    return NextResponse.json(
      { error: "Zu viele Fehlversuche. Bitte später erneut versuchen." },
      {
        status: 429,
        headers: { "Retry-After": String(gate.retryAfterSec) },
      }
    );
  }

  const body = (await req.json().catch(() => ({}))) as { password?: string };
  try {
    if (!body.password || !checkPassword(body.password)) {
      recordLoginFailure(clientKey);
      return NextResponse.json(
        { error: "Ungültiges Passwort" },
        { status: 401 }
      );
    }
    const token = await createSessionToken();
    await setSessionCookie(token);
    recordLoginSuccess(clientKey);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: "Authentifizierung ist nicht konfiguriert" },
      { status: 503 }
    );
  }
}
