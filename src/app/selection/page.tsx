"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AVAILABLE_LINK_TYPES } from "@/lib/link-types";

type Preview = {
  doctorCount: number;
  totalUrls: number;
  urlCounts: Record<string, number>;
  mock: boolean;
  sample: Array<{
    evoid: number;
    title: string | null;
    firstname: string | null;
    lastname: string | null;
    city: string | null;
    specialization: string | null;
    additionalspecialization: string | null;
  }>;
};

const PRESETS = [
  { label: "Nephrologie", specialization: "Nephrology", additionalspecialization: "" },
  {
    label: "Neonatologie",
    specialization: "Pediatrics",
    additionalspecialization: "Neonatology",
  },
  {
    label: "Päd. Intensivmedizin",
    specialization: "Pediatrics",
    additionalspecialization: "Pediatric Intensive Care",
  },
];

export default function SelectionPage() {
  const router = useRouter();
  const [mockMode, setMockMode] = useState(false);
  const [country, setCountry] = useState("Austria");
  const [specialization, setSpecialization] = useState("Nephrology");
  const [additionalspecialization, setAdditionalspecialization] = useState("");
  const [city, setCity] = useState("");
  const [titleContains, setTitleContains] = useState("");
  const [limit, setLimit] = useState(25);
  const [linkTypes, setLinkTypes] = useState<string[]>([
    "homepage",
    "linkedin",
    "researchgate",
    "orcid",
    "externalphoto",
    "expertwitness",
  ]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => setMockMode(Boolean(d.mockMode)))
      .catch(() => undefined);
  }, []);

  const filters = useMemo(
    () => ({
      country,
      specialization,
      additionalspecialization,
      city,
      titleContains,
      limit,
    }),
    [country, specialization, additionalspecialization, city, titleContains, limit]
  );

  function toggleType(id: string, available: boolean) {
    if (!available) return;
    setLinkTypes((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    setPreview(null);
  }

  async function loadPreview() {
    setLoading(true);
    setError(null);
    const res = await fetch("/api/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filters, linkTypes }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error || "Vorschau fehlgeschlagen");
      setPreview(null);
      return;
    }
    setPreview(data);
    if (data.mock) setMockMode(true);
  }

  async function startJob() {
    if (!preview) return;
    const ok = window.confirm(
      `Prüfung wirklich starten?\n\n${preview.doctorCount} Ärzte, ${preview.totalUrls} URLs.\nEs wird kein automatischer Vollscan ausgeführt – nur diese Auswahl.`
    );
    if (!ok) return;
    setStarting(true);
    setError(null);
    const res = await fetch("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filters, linkTypes, confirm: true }),
    });
    const data = await res.json();
    setStarting(false);
    if (!res.ok) {
      setError(data.error || "Start fehlgeschlagen");
      return;
    }
    router.push(`/jobs/${data.job.id}`);
  }

  return (
    <AppShell mockMode={mockMode}>
      <section className="animate-fade-up">
        <h1 className="brand text-4xl text-stone-900">Selektionsmaske</h1>
        <p className="mt-2 max-w-3xl text-stone-600">
          Legen Sie zuerst die Ärztegruppe und die zu prüfenden Linktypen fest.
          Die Prüfung startet erst nach Vorschau und ausdrücklicher Bestätigung.
        </p>
      </section>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="panel rounded-2xl p-6">
          <h2 className="brand text-2xl">Filter</h2>
          <p className="mt-1 text-sm text-stone-500">
            Bundesland und PLZ sind in der API nicht verfügbar – nutzen Sie{" "}
            <code>Ort</code>. Titel wird lokal nachgeladen gefiltert.
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <Button
                key={p.label}
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSpecialization(p.specialization);
                  setAdditionalspecialization(p.additionalspecialization);
                  setPreview(null);
                }}
              >
                {p.label}
              </Button>
            ))}
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Land</Label>
              <Input value={country} onChange={(e) => setCountry(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Ort (city, kommagetrennt)</Label>
              <Input
                placeholder="Vienna,Salzburg"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Spezialisierung / Hauptfach</Label>
              <Input
                value={specialization}
                onChange={(e) => setSpecialization(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Additivfach</Label>
              <Input
                value={additionalspecialization}
                onChange={(e) => setAdditionalspecialization(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Titel enthält (z. B. Prof)</Label>
              <Input
                value={titleContains}
                onChange={(e) => setTitleContains(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Max. Ärzte (1–500)</Label>
              <Input
                type="number"
                min={1}
                max={500}
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value) || 25)}
              />
            </div>
          </div>

          <h3 className="brand mt-8 text-xl">Linktypen</h3>
          <div className="mt-3 space-y-3">
            {AVAILABLE_LINK_TYPES.map((type) => (
              <label
                key={type.id}
                className="flex items-start gap-3 rounded-lg border border-stone-200 bg-white/70 p-3"
              >
                <Checkbox
                  checked={linkTypes.includes(type.id)}
                  disabled={!type.available}
                  onCheckedChange={() => toggleType(type.id, type.available)}
                />
                <span className="flex-1">
                  <span className="font-medium text-stone-800">{type.label}</span>
                  {!type.available ? (
                    <Badge variant="warning" className="ml-2">
                      nicht in API
                    </Badge>
                  ) : null}
                </span>
              </label>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Button onClick={loadPreview} disabled={loading || !linkTypes.length}>
              {loading ? "Lade Vorschau…" : "Vorschau laden"}
            </Button>
            <Button
              variant="secondary"
              disabled={!preview || starting || preview.totalUrls === 0}
              onClick={startJob}
            >
              {starting ? "Starte…" : "Prüfung starten"}
            </Button>
          </div>
          {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}
        </div>

        <aside className="panel rounded-2xl p-6">
          <h2 className="brand text-2xl">Zusammenfassung</h2>
          {!preview ? (
            <p className="mt-3 text-stone-500">
              Noch keine Vorschau. Laden Sie zuerst die Treffer, bevor Sie starten.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              <div className="rounded-xl bg-teal-900 px-4 py-5 text-teal-50">
                <p className="text-sm uppercase tracking-wide text-teal-200">
                  Auswahl
                </p>
                <p className="mt-1 text-3xl font-semibold">
                  {preview.doctorCount} Ärzte
                </p>
                <p className="text-teal-100">{preview.totalUrls} URLs zu prüfen</p>
              </div>
              <div className="space-y-2">
                {Object.entries(preview.urlCounts).map(([type, count]) => (
                  <div
                    key={type}
                    className="flex items-center justify-between text-sm text-stone-700"
                  >
                    <span>{type}</span>
                    <Badge variant="secondary">{count}</Badge>
                  </div>
                ))}
              </div>
              <div>
                <p className="text-sm font-medium text-stone-800">Beispieltreffer</p>
                <ul className="mt-2 space-y-2 text-sm text-stone-600">
                  {preview.sample.map((d) => (
                    <li key={d.evoid} className="rounded-md border border-stone-200 p-2">
                      {[d.title, d.firstname, d.lastname].filter(Boolean).join(" ")}
                      <span className="block text-xs text-stone-500">
                        {d.city} · {d.specialization}
                        {d.additionalspecialization
                          ? ` / ${d.additionalspecialization}`
                          : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </aside>
      </div>
    </AppShell>
  );
}
