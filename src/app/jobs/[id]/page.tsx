"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

type JobDetail = {
  job: {
    id: number;
    name: string;
    status: string;
    doctorCount: number;
    urlCount: number;
    completedCount: number;
    linkTypes: string[];
    filters: Record<string, unknown>;
    startedAt: string | null;
  };
  stats: {
    byStatus: Array<{ status: string; count: number }>;
    byType: Array<{ linkType: string; status: string; count: number }>;
    pending: number;
    done: number;
  };
  etaSeconds: number | null;
  activePauses: Array<{ domain: string; cooldownUntil: string | null }>;
};

type ResultRow = {
  id: number;
  evoid: number;
  doctorName: string | null;
  linkType: string;
  url: string;
  status: string;
  httpCode: number | null;
  normalizedError: string | null;
  mime: string | null;
};

function statusVariant(status: string) {
  if (status === "ok" || status === "redirected") return "success" as const;
  if (status === "broken" || status === "invalid_content") return "danger" as const;
  if (status === "blocked" || status === "captcha") return "warning" as const;
  if (status === "temporary") return "secondary" as const;
  return "outline" as const;
}

export default function JobDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [results, setResults] = useState<ResultRow[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [mockMode, setMockMode] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [dRes, rRes, meRes] = await Promise.all([
      fetch(`/api/jobs/${id}`),
      fetch(
        `/api/jobs/${id}/results?${new URLSearchParams({
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(typeFilter ? { linkType: typeFilter } : {}),
          limit: "300",
        })}`
      ),
      fetch("/api/auth/me"),
    ]);
    if (dRes.ok) setDetail(await dRes.json());
    if (rRes.ok) {
      const data = await rRes.json();
      setResults(data.results || []);
    }
    if (meRes.ok) {
      const me = await meRes.json();
      setMockMode(Boolean(me.mockMode));
    }
  }, [id, statusFilter, typeFilter]);

  useEffect(() => {
    load();
    const t = setInterval(async () => {
      // In-process worker tick so checks continue without a separate process
      // (e.g. published hosting). Harmless alongside the standalone worker.
      try {
        await fetch("/api/worker/tick", { method: "POST" });
      } catch {
        /* ignore */
      }
      await load();
    }, 2500);
    return () => clearInterval(t);
  }, [load]);

  async function control(action: string) {
    setError(null);
    const res = await fetch(`/api/jobs/${id}/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Aktion fehlgeschlagen");
      return;
    }
    await load();
  }

  const progress = useMemo(() => {
    if (!detail?.job.urlCount) return 0;
    return Math.round((detail.job.completedCount / detail.job.urlCount) * 100);
  }, [detail]);

  const errorByType = useMemo(() => {
    if (!detail) return [] as Array<{ type: string; errors: number }>;
    const map = new Map<string, number>();
    for (const row of detail.stats.byType) {
      if (["ok", "redirected", "pending", "missing"].includes(row.status)) continue;
      map.set(row.linkType, (map.get(row.linkType) || 0) + row.count);
    }
    return [...map.entries()].map(([type, errors]) => ({ type, errors }));
  }, [detail]);

  if (!detail) {
    return (
      <AppShell>
        <p className="text-stone-600">Lade Auftrag…</p>
      </AppShell>
    );
  }

  const { job, stats, etaSeconds, activePauses } = detail;

  return (
    <AppShell mockMode={mockMode}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-stone-500">Auftrag #{job.id}</p>
          <h1 className="brand text-4xl text-stone-900">{job.name}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge>{job.status}</Badge>
            <Badge variant="secondary">
              {job.completedCount}/{job.urlCount} Checks
            </Badge>
            {etaSeconds != null ? (
              <Badge variant="outline">
                ETA ~ {Math.max(1, Math.round(etaSeconds / 60))} min
              </Badge>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            disabled={job.status !== "running"}
            onClick={() => control("pause")}
          >
            Pause
          </Button>
          <Button
            variant="secondary"
            disabled={!["paused", "confirming"].includes(job.status)}
            onClick={() => control("resume")}
          >
            Fortsetzen
          </Button>
          <Button
            variant="destructive"
            disabled={!["running", "paused", "confirming"].includes(job.status)}
            onClick={() => control("stop")}
          >
            Stopp
          </Button>
          <Button variant="outline" asChild>
            <a href={`/api/jobs/${id}/export?format=csv`}>CSV</a>
          </Button>
          <Button variant="outline" asChild>
            <a href={`/api/jobs/${id}/export?format=xlsx`}>Excel</a>
          </Button>
        </div>
      </div>
      {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}

      <div className="panel mt-6 rounded-2xl p-6">
        <div className="flex items-center justify-between gap-4">
          <p className="font-medium text-stone-800">Fortschritt</p>
          <p className="text-sm text-stone-500">{progress}%</p>
        </div>
        <Progress className="mt-3" value={progress} />
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg bg-stone-100 p-3">
            <p className="text-xs uppercase text-stone-500">Offen</p>
            <p className="text-2xl font-semibold">{stats.pending}</p>
          </div>
          <div className="rounded-lg bg-stone-100 p-3">
            <p className="text-xs uppercase text-stone-500">Erledigt</p>
            <p className="text-2xl font-semibold">{stats.done}</p>
          </div>
          <div className="rounded-lg bg-stone-100 p-3">
            <p className="text-xs uppercase text-stone-500">Domain-Pausen</p>
            <p className="text-2xl font-semibold">{activePauses.length}</p>
          </div>
          <div className="rounded-lg bg-stone-100 p-3">
            <p className="text-xs uppercase text-stone-500">Ärzte</p>
            <p className="text-2xl font-semibold">{job.doctorCount}</p>
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="panel rounded-2xl p-6">
          <h2 className="brand text-xl">Statusverteilung</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {stats.byStatus.map((s) => (
              <li key={s.status} className="flex justify-between">
                <span>{s.status}</span>
                <Badge variant={statusVariant(s.status)}>{s.count}</Badge>
              </li>
            ))}
          </ul>
        </div>
        <div className="panel rounded-2xl p-6">
          <h2 className="brand text-xl">Fehler je Linktyp</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {errorByType.map((row) => (
              <li key={row.type} className="flex justify-between">
                <span>{row.type}</span>
                <Badge variant="danger">{row.errors}</Badge>
              </li>
            ))}
            {!errorByType.length ? (
              <li className="text-stone-500">Noch keine Fehler.</li>
            ) : null}
          </ul>
          {activePauses.length ? (
            <div className="mt-4 border-t border-stone-200 pt-4">
              <p className="text-sm font-medium">Aktive Sicherheitspausen</p>
              <ul className="mt-2 space-y-1 text-xs text-stone-600">
                {activePauses.map((p) => (
                  <li key={p.domain}>
                    {p.domain}
                    {p.cooldownUntil
                      ? ` bis ${new Date(p.cooldownUntil).toLocaleTimeString("de-AT")}`
                      : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      <div className="panel mt-6 rounded-2xl p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="brand text-xl">Ergebnistabelle</h2>
          <div className="flex flex-wrap gap-2">
            <select
              className="h-9 rounded-md border border-stone-300 bg-white px-2 text-sm"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">Alle Status</option>
              {[
                "pending",
                "ok",
                "redirected",
                "broken",
                "blocked",
                "temporary",
                "captcha",
                "invalid_content",
                "missing",
              ].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              className="h-9 rounded-md border border-stone-300 bg-white px-2 text-sm"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="">Alle Typen</option>
              {job.linkTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[800px] text-left text-sm">
            <thead className="bg-stone-100 text-stone-600">
              <tr>
                <th className="px-3 py-2">Arzt</th>
                <th className="px-3 py-2">Typ</th>
                <th className="px-3 py-2">URL</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">HTTP</th>
                <th className="px-3 py-2">Hinweis</th>
              </tr>
            </thead>
            <tbody>
              {results.map((row) => (
                <tr key={row.id} className="border-t border-stone-200 align-top">
                  <td className="px-3 py-2">
                    <div>{row.doctorName}</div>
                    <div className="text-xs text-stone-500">{row.evoid}</div>
                  </td>
                  <td className="px-3 py-2">{row.linkType}</td>
                  <td className="px-3 py-2">
                    <a
                      className="break-all text-teal-800 underline"
                      href={row.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {row.url}
                    </a>
                  </td>
                  <td className="px-3 py-2">
                    <Badge variant={statusVariant(row.status)}>{row.status}</Badge>
                  </td>
                  <td className="px-3 py-2">{row.httpCode ?? "—"}</td>
                  <td className="px-3 py-2 text-stone-600">
                    {row.normalizedError || row.mime || "—"}
                  </td>
                </tr>
              ))}
              {!results.length ? (
                <tr>
                  <td className="px-3 py-6 text-stone-500" colSpan={6}>
                    Keine Ergebnisse für den Filter.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
