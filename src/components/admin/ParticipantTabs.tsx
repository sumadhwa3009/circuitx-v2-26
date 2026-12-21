"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const BASE = "/admincircuitx/participants";
const OTHERS = ["people", "publish", "payments", "import", "xfactor", "feedback"].map((s) => `${BASE}/${s}`);
const TABS = [
  { href: BASE, label: "Teams", on: (p: string) => p === BASE || (p.startsWith(`${BASE}/`) && !OTHERS.some((o) => p.startsWith(o))) },
  { href: `${BASE}/people`, label: "People", on: (p: string) => p.startsWith(`${BASE}/people`) },
  { href: `${BASE}/publish`, label: "Publish", on: (p: string) => p.startsWith(`${BASE}/publish`) },
  { href: `${BASE}/payments`, label: "Payments", on: (p: string) => p.startsWith(`${BASE}/payments`) },
  { href: `${BASE}/import`, label: "Import", on: (p: string) => p.startsWith(`${BASE}/import`) },
  { href: `${BASE}/feedback`, label: "Feedback", on: (p: string) => p.startsWith(`${BASE}/feedback`) },
  { href: `${BASE}/xfactor`, label: "X-Factor", on: (p: string) => p.startsWith(`${BASE}/xfactor`) },
];

export function ParticipantTabs() {
  const path = usePathname().replace(/\/$/, "");
  return (
    <nav className="atabs" aria-label="Participants sections">
      {TABS.map((t) => {
        const on = t.on(path);
        return <Link key={t.href} href={t.href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>{t.label}</Link>;
      })}
    </nav>
  );
}
