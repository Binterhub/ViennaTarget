export const AVAILABLE_LINK_TYPES = [
  {
    id: "homepage",
    label: "Homepage",
    apiField: "homepage",
    available: true,
    rateLimitMs: 400,
  },
  {
    id: "linkedin",
    label: "LinkedIn",
    apiField: "linkedin",
    available: true,
    rateLimitMs: 5000,
  },
  {
    id: "researchgate",
    label: "ResearchGate",
    apiField: "researchgate",
    available: true,
    rateLimitMs: 4000,
  },
  {
    id: "orcid",
    label: "ORCID",
    apiField: "orcid",
    available: true,
    rateLimitMs: 800,
  },
  {
    id: "externalphoto",
    label: "Bild-URL",
    apiField: "externalphoto",
    available: true,
    rateLimitMs: 600,
  },
  {
    id: "expertwitness",
    label: "Sachverständigenprofil (SV)",
    apiField: "expertwitness",
    available: true,
    rateLimitMs: 800,
  },
  {
    id: "wikipedia",
    label: "Wikipedia",
    apiField: null,
    available: false,
    rateLimitMs: 1000,
  },
  {
    id: "cv",
    label: "Lebenslauf / CV",
    apiField: null,
    available: false,
    rateLimitMs: 1000,
  },
] as const;

export type LinkTypeId = (typeof AVAILABLE_LINK_TYPES)[number]["id"];

export const CHECKABLE_LINK_TYPES = AVAILABLE_LINK_TYPES.filter((t) => t.available);

export function getLinkTypeMeta(id: string) {
  return AVAILABLE_LINK_TYPES.find((t) => t.id === id);
}

export function looksLikeUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  const v = value.trim();
  if (!v) return false;
  if (/^https?:\/\//i.test(v)) return true;
  if (/^www\./i.test(v)) return true;
  return false;
}

export function normalizeOrcidUrl(value: string): string {
  const trimmed = value.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const id = trimmed.replace(/^orcid\.org\//i, "");
  return `https://orcid.org/${id}`;
}

export function normalizeUrlCandidate(
  linkType: string,
  value: string | null | undefined
): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (linkType === "orcid") {
    return normalizeOrcidUrl(trimmed);
  }

  if (linkType === "expertwitness" && !looksLikeUrl(trimmed)) {
    return null;
  }

  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^www\./i.test(trimmed)) return `https://${trimmed}`;
  if (linkType === "externalphoto" && /^\/\//.test(trimmed)) {
    return `https:${trimmed}`;
  }
  if (looksLikeUrl(trimmed) || trimmed.includes(".")) {
    return `https://${trimmed}`;
  }
  return null;
}
