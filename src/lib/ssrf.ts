import dns from "node:dns/promises";
import net from "node:net";
import { Agent, fetch as undiciFetch, type RequestInit as UndiciRequestInit } from "undici";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.google",
]);

export type PinnedTarget = {
  url: URL;
  hostname: string;
  pinnedIp: string;
  family: 4 | 6;
};

function ipToLong(ip: string): number | null {
  if (!net.isIPv4(ip)) return null;
  return ip.split(".").reduce((acc, oct) => (acc << 8) + Number(oct), 0) >>> 0;
}

function isPrivateIpv4(ip: string): boolean {
  const n = ipToLong(ip);
  if (n === null) return true;
  if ((n & 0xff000000) === 0x00000000) return true;
  if ((n & 0xff000000) === 0x0a000000) return true;
  if ((n & 0xff000000) === 0x7f000000) return true;
  if ((n & 0xffff0000) === 0xa9fe0000) return true;
  if ((n & 0xfff00000) === 0xac100000) return true;
  if ((n & 0xffff0000) === 0xc0a80000) return true;
  if ((n & 0xffc00000) === 0x64400000) return true;
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::1") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  if (normalized.startsWith("fe80")) return true;
  // IPv4-mapped IPv6 (:ffff:a.b.c.d)
  const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped?.[1]) return isPrivateIpv4(mapped[1]);
  return false;
}

export function isBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateIpv4(ip);
  if (net.isIPv6(ip)) return isPrivateIpv6(ip);
  return true;
}

/** Resolve and validate URL; pin the IP used for the subsequent connection. */
export async function resolvePinnedTarget(rawUrl: string): Promise<PinnedTarget> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Ungültige URL");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Nur http/https erlaubt");
  }
  if (url.username || url.password) {
    throw new Error("URL mit Credentials blockiert (SSRF)");
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith(".local")) {
    throw new Error("Hostname blockiert (SSRF)");
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new Error("Private IP blockiert (SSRF)");
    }
    return {
      url,
      hostname,
      pinnedIp: hostname,
      family: net.isIPv6(hostname) ? 6 : 4,
    };
  }

  let lookup: { address: string; family: number };
  try {
    lookup = await dns.lookup(hostname, { verbatim: true });
  } catch {
    throw new Error("DNS-Auflösung fehlgeschlagen");
  }

  if (isBlockedIp(lookup.address)) {
    throw new Error("Aufgelöste IP ist privat (SSRF)");
  }

  return {
    url,
    hostname,
    pinnedIp: lookup.address,
    family: lookup.family === 6 ? 6 : 4,
  };
}

/** @deprecated use resolvePinnedTarget + fetchPinned */
export async function assertSafeUrl(rawUrl: string): Promise<URL> {
  const target = await resolvePinnedTarget(rawUrl);
  return target.url;
}

function pinnedAgent(target: PinnedTarget) {
  return new Agent({
    connect: {
      servername: target.hostname,
      lookup: (_hostname, _options, callback) => {
        callback(null, target.pinnedIp, target.family);
      },
    },
  });
}

/** Fetch using the pinned IP from resolvePinnedTarget (blocks DNS rebinding). */
export async function fetchPinned(
  target: PinnedTarget,
  init: UndiciRequestInit = {}
) {
  const dispatcher = pinnedAgent(target);
  try {
    return await undiciFetch(target.url.toString(), {
      ...init,
      dispatcher,
    });
  } finally {
    await dispatcher.close();
  }
}
