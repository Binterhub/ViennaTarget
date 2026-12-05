"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function AppShell({
  children,
  mockMode,
}: {
  children: React.ReactNode;
  mockMode?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const nav = [
    { href: "/selection", label: "Selektion" },
    { href: "/jobs", label: "Aufträge" },
  ];

  return (
    <div className="min-h-screen">
      <header className="border-b border-stone-300/70 bg-[#fffdf8]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4">
          <div>
            <Link href="/selection" className="brand text-2xl text-stone-900">
              HCP Link Validator
            </Link>
            {mockMode ? (
              <p className="text-xs text-amber-800">
                Mock-Modus aktiv — Sample-Ärzte, keine Live-Expertmed-Daten
              </p>
            ) : null}
          </div>
          <nav className="flex items-center gap-2">
            {nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "rounded-md px-3 py-2 text-sm",
                  pathname.startsWith(item.href)
                    ? "bg-teal-800 text-white"
                    : "text-stone-700 hover:bg-stone-100"
                )}
              >
                {item.label}
              </Link>
            ))}
            <Button variant="outline" size="sm" onClick={logout}>
              Abmelden
            </Button>
          </nav>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-4 py-8">{children}</div>
    </div>
  );
}
