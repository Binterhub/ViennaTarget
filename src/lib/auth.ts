import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

const COOKIE_NAME = "hcp_session";

function requireEnv(name: "SESSION_SECRET" | "APP_PASSWORD"): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is not configured`);
  }
  return value;
}

function getSecret() {
  return new TextEncoder().encode(requireEnv("SESSION_SECRET"));
}

export function isAuthConfigured() {
  return Boolean(
    process.env.SESSION_SECRET?.trim() && process.env.APP_PASSWORD?.trim()
  );
}

export async function createSessionToken() {
  return new SignJWT({ role: "operator" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getSecret());
}

export async function verifySessionToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    return payload;
  } catch {
    return null;
  }
}

export async function setSessionCookie(token: string) {
  const jar = await cookies();
  jar.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(COOKIE_NAME);
}

export async function getSession() {
  if (!process.env.SESSION_SECRET?.trim()) return null;
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export function checkPassword(password: string) {
  const expected = requireEnv("APP_PASSWORD");
  return password === expected;
}

export { COOKIE_NAME };
