import {
  CHECKABLE_LINK_TYPES,
  normalizeUrlCandidate,
  type LinkTypeId,
} from "./link-types";

const BASE_URL = process.env.EXPERTMED_API_BASE ?? "https://api.expertmed.at";

export type DoctorSearchFilters = {
  country?: string;
  specialization?: string;
  additionalspecialization?: string;
  city?: string;
  lastname?: string;
  firstname?: string;
  titleContains?: string;
  limit?: number;
};

export type Doctor = {
  evoid: number;
  title: string | null;
  country: string | null;
  countrycode: string | null;
  firstname: string | null;
  lastname: string | null;
  city: string | null;
  specialization: string | null;
  additionalspecialization: string | null;
  orcid: string | null;
  homepage: string | null;
  facebook: string | null;
  researchgate: string | null;
  linkedin: string | null;
  externalphoto: string | null;
  expertwitness: string | null;
  [key: string]: unknown;
};

export type PreviewCounts = {
  doctorCount: number;
  urlCounts: Record<string, number>;
  totalUrls: number;
  doctors: Doctor[];
  mock: boolean;
};

const MOCK_DOCTORS: Doctor[] = [
  {
    evoid: 1001,
    title: "Prof. Dr.",
    country: "Austria",
    countrycode: "AT",
    firstname: "Anna",
    lastname: "Nephro",
    city: "Vienna",
    specialization: "Nephrology",
    additionalspecialization: null,
    orcid: "0000-0002-1825-0097",
    homepage: "https://example.org/dr-nephro",
    facebook: null,
    researchgate: "https://www.researchgate.net/profile/Example-Nephro",
    linkedin: "https://www.linkedin.com/in/example-nephro",
    externalphoto: "https://via.placeholder.com/150.jpg",
    expertwitness: "https://example.org/sv/nephro",
  },
  {
    evoid: 1002,
    title: "Dr.",
    country: "Austria",
    countrycode: "AT",
    firstname: "Ben",
    lastname: "Neonat",
    city: "Salzburg",
    specialization: "Pediatrics",
    additionalspecialization: "Neonatology",
    orcid: null,
    homepage: "https://httpstat.us/404",
    facebook: null,
    researchgate: null,
    linkedin: null,
    externalphoto: "https://httpstat.us/200",
    expertwitness: "yes",
  },
  {
    evoid: 1003,
    title: "Univ.-Prof. Dr.",
    country: "Austria",
    countrycode: "AT",
    firstname: "Clara",
    lastname: "Intensiv",
    city: "Graz",
    specialization: "Pediatrics",
    additionalspecialization: "Pediatric Intensive Care",
    orcid: "ACCT-000050",
    homepage: "https://example.com",
    facebook: null,
    researchgate: null,
    linkedin: "https://www.linkedin.com/in/example-intensiv",
    externalphoto: null,
    expertwitness: null,
  },
];

let cachedToken: { token: string; expiresAt: number } | null = null;

function hasApiKey() {
  return Boolean(process.env.EXPERTMED_API_KEY?.trim());
}

function envForcesMock() {
  const v = process.env.EXPERTMED_USE_MOCK?.trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

/** True when the app should prefer sample doctors (no live Expertmed calls). */
export function isMockMode() {
  return envForcesMock() || !hasApiKey();
}

function mockSearch(filters: DoctorSearchFilters, limit: number) {
  return applyLocalFilters(MOCK_DOCTORS, filters).slice(0, limit);
}

async function fetchToken(): Promise<string> {
  const apiKey = process.env.EXPERTMED_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("EXPERTMED_API_KEY fehlt");
  }

  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.token;
  }

  // No body: empty string bodies become text/plain and Expertmed returns 415.
  const res = await fetch(`${BASE_URL}/api/auth/token`, {
    method: "POST",
    headers: {
      "X-API-Key": apiKey,
      Accept: "application/json",
    },
  });

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        "Expertmed hat den API-Key abgelehnt (401/403). Bitte EXPERTMED_API_KEY in den Secrets prüfen."
      );
    }
    throw new Error(`Token-Anfrage fehlgeschlagen (${res.status})`);
  }

  const data = (await res.json()) as Record<string, unknown>;
  const nested =
    data && typeof data === "object"
      ? ((data.data as Record<string, unknown> | undefined) ??
        (data.result as Record<string, unknown> | undefined) ??
        (data.value as Record<string, unknown> | undefined))
      : undefined;

  const candidates = [
    data.token,
    data.access_token,
    data.accessToken,
    data.jwt,
    nested?.token,
    nested?.access_token,
    nested?.accessToken,
    nested?.jwt,
  ];
  const token = candidates.find((v): v is string => typeof v === "string" && v.length > 0);
  if (!token) {
    throw new Error("Token-Antwort ohne JWT");
  }

  const ttlRaw = data.expiresIn ?? data.expires_in ?? nested?.expiresIn ?? nested?.expires_in;
  const ttlSec = typeof ttlRaw === "number" && ttlRaw > 0 ? ttlRaw : 3600;
  cachedToken = { token, expiresAt: Date.now() + ttlSec * 1000 };
  return token;
}

function buildSearchBody(filters: DoctorSearchFilters) {
  const group: Record<string, string> = {};
  group.country = filters.country?.trim() || "Austria";
  if (filters.specialization?.trim()) {
    group.specialization = filters.specialization.trim();
  }
  if (filters.additionalspecialization?.trim()) {
    group.additionalspecialization = filters.additionalspecialization.trim();
  }
  if (filters.city?.trim()) {
    group.city = filters.city.trim();
  }
  if (filters.lastname?.trim()) {
    group.lastname = filters.lastname.trim();
  }
  if (filters.firstname?.trim()) {
    group.firstname = filters.firstname.trim();
  }
  return [group];
}

function applyLocalFilters(doctors: Doctor[], filters: DoctorSearchFilters) {
  let result = doctors;
  if (filters.titleContains?.trim()) {
    const needle = filters.titleContains.trim().toLowerCase();
    result = result.filter((d) => (d.title ?? "").toLowerCase().includes(needle));
  }
  if (filters.specialization?.trim() && isMockMode()) {
    const needle = filters.specialization.trim().toLowerCase();
    result = result.filter((d) =>
      (d.specialization ?? "").toLowerCase().includes(needle)
    );
  }
  if (filters.additionalspecialization?.trim() && isMockMode()) {
    const needle = filters.additionalspecialization.trim().toLowerCase();
    result = result.filter((d) =>
      (d.additionalspecialization ?? "").toLowerCase().includes(needle)
    );
  }
  if (filters.city?.trim() && isMockMode()) {
    const cities = filters.city
      .split(",")
      .map((c) => c.trim().toLowerCase())
      .filter(Boolean);
    result = result.filter((d) =>
      cities.some((c) => (d.city ?? "").toLowerCase().includes(c))
    );
  }
  return result;
}

export async function searchDoctors(
  filters: DoctorSearchFilters
): Promise<{ doctors: Doctor[]; mock: boolean }> {
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 500);

  if (isMockMode()) {
    return { doctors: mockSearch(filters, limit), mock: true };
  }

  try {
    const token = await fetchToken();
    const body = buildSearchBody(filters);
    const res = await fetch(
      `${BASE_URL}/api/doctorsearch?skip=0&take=${limit}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      }
    );

    if (!res.ok) {
      // Auth or upstream outage → sample data so selection UI stays usable
      if (
        res.status === 401 ||
        res.status === 403 ||
        res.status >= 500
      ) {
        cachedToken = null;
        return { doctors: mockSearch(filters, limit), mock: true };
      }
      throw new Error(`Doctorsearch fehlgeschlagen (${res.status})`);
    }

    const data = await res.json();
    const rawList: Doctor[] = Array.isArray(data)
      ? data
      : Array.isArray(data?.results)
        ? data.results
        : Array.isArray(data?.data)
          ? data.data
          : [];

    const doctors = applyLocalFilters(rawList, filters);
    return { doctors, mock: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (
      /API-Key abgelehnt|EXPERTMED_API_KEY fehlt|401|403|500|502|503|Token-Anfrage|Doctorsearch fehlgeschlagen/i.test(
        message
      )
    ) {
      cachedToken = null;
      return { doctors: mockSearch(filters, limit), mock: true };
    }
    throw err;
  }
}

export function extractUrlsForDoctor(
  doctor: Doctor,
  linkTypes: string[]
): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const type of linkTypes) {
    const meta = CHECKABLE_LINK_TYPES.find((t) => t.id === type);
    if (!meta?.apiField) {
      out[type] = null;
      continue;
    }
    const raw = doctor[meta.apiField];
    const value = typeof raw === "string" ? raw : null;
    out[type] = normalizeUrlCandidate(type, value);
  }
  return out;
}

export function countUrls(
  doctors: Doctor[],
  linkTypes: string[]
): { urlCounts: Record<string, number>; totalUrls: number } {
  const urlCounts: Record<string, number> = {};
  for (const type of linkTypes) urlCounts[type] = 0;

  for (const doctor of doctors) {
    const urls = extractUrlsForDoctor(doctor, linkTypes);
    for (const type of linkTypes) {
      if (urls[type]) urlCounts[type] += 1;
    }
  }

  const totalUrls = Object.values(urlCounts).reduce((a, b) => a + b, 0);
  return { urlCounts, totalUrls };
}

export async function previewSelection(
  filters: DoctorSearchFilters,
  linkTypes: LinkTypeId[] | string[]
): Promise<PreviewCounts> {
  const checkable = linkTypes.filter((t) =>
    CHECKABLE_LINK_TYPES.some((c) => c.id === t)
  );
  const { doctors, mock } = await searchDoctors(filters);
  const { urlCounts, totalUrls } = countUrls(doctors, checkable);
  return {
    doctorCount: doctors.length,
    urlCounts,
    totalUrls,
    doctors,
    mock,
  };
}
