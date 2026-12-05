import { getLinkTypeMeta } from "@/lib/link-types";
import { sleep } from "@/lib/utils";

const lastHit = new Map<string, number>();

export async function waitForBudget(linkType: string, domain: string) {
  const meta = getLinkTypeMeta(linkType);
  const envKey = `RATE_${linkType.toUpperCase()}_MS`;
  const base =
    Number(process.env[envKey]) ||
    meta?.rateLimitMs ||
    Number(process.env.RATE_DEFAULT_MS || 500);

  const domainKey = `domain:${domain}`;
  const typeKey = `type:${linkType}`;
  const now = Date.now();
  const last = Math.max(lastHit.get(domainKey) ?? 0, lastHit.get(typeKey) ?? 0);
  const wait = Math.max(0, last + base - now);
  if (wait > 0) await sleep(wait);
  const done = Date.now();
  lastHit.set(domainKey, done);
  lastHit.set(typeKey, done);
}

export function domainFromUrl(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "invalid";
  }
}
