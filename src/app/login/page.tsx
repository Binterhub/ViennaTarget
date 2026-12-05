"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function LoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    setLoading(false);
    if (!res.ok) {
      setError("Anmeldung fehlgeschlagen");
      return;
    }
    router.push("/selection");
    router.refresh();
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-lg items-center px-4">
      <div className="panel animate-fade-up w-full rounded-2xl p-8">
        <p className="brand text-sm uppercase tracking-[0.2em] text-teal-800">
          Expertmed Quality
        </p>
        <h1 className="brand mt-2 text-4xl text-stone-900">HCP Link Validator</h1>
        <p className="mt-3 text-stone-600">
          Melden Sie sich an, um eine Ärztegruppe zu selektieren und Profil-Links
          zu prüfen.
        </p>
        <form onSubmit={onSubmit} className="mt-8 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="password">App-Passwort</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Prüfe…" : "Anmelden"}
          </Button>
        </form>
      </div>
    </main>
  );
}
