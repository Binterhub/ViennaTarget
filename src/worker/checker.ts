import { imageSize } from "image-size";
import { getLinkTypeMeta } from "@/lib/link-types";
import { fetchPinned, resolvePinnedTarget } from "@/lib/ssrf";

export type CheckResult = {
  status:
    | "ok"
    | "redirected"
    | "broken"
    | "blocked"
    | "temporary"
    | "captcha"
    | "invalid_content"
    | "missing";
  httpCode: number | null;
  normalizedError: string | null;
  redirectChain: string[];
  mime: string | null;
  retryAfterMs?: number;
};

const MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_DOWNLOAD_BYTES = 1_500_000;

type HeaderReader = { get(name: string): string | null };
type ReadableResponse = {
  headers: HeaderReader;
  // undici/DOM stream generics differ; treat body as opaque readable
  body: { getReader(): ReadableStreamDefaultReader<Uint8Array> } | null;
  arrayBuffer(): Promise<ArrayBuffer>;
};

function looksLikeCaptcha(bodySnippet: string, headers: HeaderReader): boolean {
  const server = (headers.get("server") || "").toLowerCase();
  const cf = headers.get("cf-mitigated") || headers.get("cf-challenge");
  if (cf) return true;
  const snippet = bodySnippet.toLowerCase();
  return (
    snippet.includes("captcha") ||
    snippet.includes("cf-challenge") ||
    snippet.includes("attention required") ||
    snippet.includes("verify you are human") ||
    (server.includes("cloudflare") && snippet.includes("challenge"))
  );
}

async function readLimited(
  res: ReadableResponse,
  limit = MAX_DOWNLOAD_BYTES
): Promise<Buffer> {
  if (!res.body) {
    const ab = await res.arrayBuffer();
    return Buffer.from(ab).subarray(0, limit);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > limit) {
      chunks.push(value.subarray(0, Math.max(0, limit - (total - value.byteLength))));
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
      break;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

export async function checkUrl(
  url: string,
  linkType: string
): Promise<CheckResult> {
  if (!url?.trim()) {
    return {
      status: "missing",
      httpCode: null,
      normalizedError: "URL fehlt",
      redirectChain: [],
      mime: null,
    };
  }

  const redirectChain: string[] = [];
  let current = url;
  const meta = getLinkTypeMeta(linkType);
  const timeoutMs = Number(process.env.CHECK_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const pinned = await resolvePinnedTarget(current);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      let res: Awaited<ReturnType<typeof fetchPinned>>;
      try {
        res = await fetchPinned(pinned, {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: {
            "User-Agent":
              process.env.CHECK_USER_AGENT ||
              "HCP-Link-Validator/1.0 (+internal quality check; respectful)",
            Accept: "*/*",
          },
        });
      } finally {
        clearTimeout(timer);
      }

      const location = res.headers.get("location");
      if ([301, 302, 303, 307, 308].includes(res.status) && location) {
        redirectChain.push(current);
        current = new URL(location, current).toString();
        continue;
      }

      const mime = res.headers.get("content-type");
      const retryAfter = res.headers.get("retry-after");
      let retryAfterMs: number | undefined;
      if (retryAfter) {
        const asInt = Number(retryAfter);
        if (!Number.isNaN(asInt)) {
          retryAfterMs = asInt * 1000;
        } else {
          const dateMs = Date.parse(retryAfter);
          if (!Number.isNaN(dateMs)) retryAfterMs = Math.max(0, dateMs - Date.now());
        }
      }

      if (res.status === 429) {
        return {
          status: "temporary",
          httpCode: 429,
          normalizedError: "Rate limit (429)",
          redirectChain,
          mime,
          retryAfterMs: retryAfterMs ?? (meta?.rateLimitMs ?? 5000) * 3,
        };
      }

      if (res.status === 403 || res.status === 401) {
        const buf = await readLimited(res, 64_000);
        const snippet = buf.toString("utf8");
        if (looksLikeCaptcha(snippet, res.headers)) {
          return {
            status: "captcha",
            httpCode: res.status,
            normalizedError: "CAPTCHA / Bot-Schutz",
            redirectChain,
            mime,
          };
        }
        return {
          status: "blocked",
          httpCode: res.status,
          normalizedError: `Zugriff blockiert (${res.status})`,
          redirectChain,
          mime,
        };
      }

      if (res.status === 404 || res.status === 410) {
        return {
          status: "broken",
          httpCode: res.status,
          normalizedError: res.status === 410 ? "Gone (410)" : "Not Found (404)",
          redirectChain,
          mime,
        };
      }

      if (res.status >= 500) {
        return {
          status: "temporary",
          httpCode: res.status,
          normalizedError: `Serverfehler (${res.status})`,
          redirectChain,
          mime,
          retryAfterMs: 10_000,
        };
      }

      if (res.status < 200 || res.status >= 300) {
        return {
          status: "broken",
          httpCode: res.status,
          normalizedError: `Unerwarteter Status (${res.status})`,
          redirectChain,
          mime,
        };
      }

      const buf = await readLimited(res);
      const snippet = buf.subarray(0, 64_000).toString("utf8");
      if (looksLikeCaptcha(snippet, res.headers)) {
        return {
          status: "captcha",
          httpCode: res.status,
          normalizedError: "CAPTCHA trotz HTTP 200",
          redirectChain,
          mime,
        };
      }

      if (linkType === "externalphoto") {
        const isImageMime = Boolean(mime && /^image\//i.test(mime));
        try {
          const dim = imageSize(buf);
          if (!dim.width || !dim.height) {
            return {
              status: "invalid_content",
              httpCode: res.status,
              normalizedError: "Bild nicht dekodierbar",
              redirectChain,
              mime,
            };
          }
          if (!isImageMime) {
            return {
              status: "invalid_content",
              httpCode: res.status,
              normalizedError: `Unerwarteter MIME-Type: ${mime ?? "unbekannt"}`,
              redirectChain,
              mime,
            };
          }
        } catch {
          return {
            status: "invalid_content",
            httpCode: res.status,
            normalizedError: isImageMime
              ? "Bild-Header nicht lesbar"
              : `Kein Bild (MIME: ${mime ?? "unbekannt"})`,
            redirectChain,
            mime,
          };
        }
      }

      if (linkType === "orcid" && !/orcid\.org/i.test(current) && res.status === 200) {
        // accept redirects onto orcid; if final host is weird still mark ok if 200
      }

      return {
        status: redirectChain.length ? "redirected" : "ok",
        httpCode: res.status,
        normalizedError: null,
        redirectChain,
        mime,
      };
    }

    return {
      status: "temporary",
      httpCode: null,
      normalizedError: "Zu viele Redirects",
      redirectChain,
      mime: null,
      retryAfterMs: 15_000,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/abort|timeout/i.test(message)) {
      return {
        status: "temporary",
        httpCode: null,
        normalizedError: "Timeout",
        redirectChain,
        mime: null,
        retryAfterMs: 8_000,
      };
    }
    if (/DNS/i.test(message)) {
      return {
        status: "broken",
        httpCode: null,
        normalizedError: "DNS-Fehler",
        redirectChain,
        mime: null,
      };
    }
    if (/TLS|SSL|certificate/i.test(message)) {
      return {
        status: "broken",
        httpCode: null,
        normalizedError: "TLS-Fehler",
        redirectChain,
        mime: null,
      };
    }
    if (/SSRF|privat|Hostname blockiert|Nur http/i.test(message)) {
      return {
        status: "blocked",
        httpCode: null,
        normalizedError: message,
        redirectChain,
        mime: null,
      };
    }
    return {
      status: "temporary",
      httpCode: null,
      normalizedError: message.slice(0, 240),
      redirectChain,
      mime: null,
      retryAfterMs: 5_000,
    };
  }
}
