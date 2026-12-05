"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";

type Job = {
  id: number;
  name: string;
  status: string;
  doctorCount: number;
  urlCount: number;
  completedCount: number;
  createdAt: string;
};

function statusVariant(status: string) {
  if (status === "completed") return "success" as const;
  if (status === "failed" || status === "stopped") return "danger" as const;
  if (status === "running") return "default" as const;
  if (status === "paused") return "warning" as const;
  return "secondary" as const;
}

export default function JobsPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [mockMode, setMockMode] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => setMockMode(Boolean(d.mockMode)))
      .catch(() => undefined);
    fetch("/api/jobs")
      .then((r) => r.json())
      .then((d) => setJobs(d.jobs || []));
  }, []);

  return (
    <AppShell mockMode={mockMode}>
      <h1 className="brand text-4xl text-stone-900">Prüfaufträge</h1>
      <p className="mt-2 text-stone-600">
        Persistente Jobs – Pause und Fortsetzen auch nach Browser-Neustart.
      </p>

      <div className="panel mt-6 overflow-hidden rounded-2xl">
        <table className="w-full text-left text-sm">
          <thead className="bg-stone-100 text-stone-600">
            <tr>
              <th className="px-4 py-3">ID</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Fortschritt</th>
              <th className="px-4 py-3">Erstellt</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.id} className="border-t border-stone-200">
                <td className="px-4 py-3">{job.id}</td>
                <td className="px-4 py-3">
                  <Link className="text-teal-800 underline" href={`/jobs/${job.id}`}>
                    {job.name}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <Badge variant={statusVariant(job.status)}>{job.status}</Badge>
                </td>
                <td className="px-4 py-3">
                  {job.completedCount}/{job.urlCount} ({job.doctorCount} Ärzte)
                </td>
                <td className="px-4 py-3">
                  {new Date(job.createdAt).toLocaleString("de-AT")}
                </td>
              </tr>
            ))}
            {!jobs.length ? (
              <tr>
                <td className="px-4 py-8 text-stone-500" colSpan={5}>
                  Noch keine Aufträge. Starten Sie eine Selektion.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
