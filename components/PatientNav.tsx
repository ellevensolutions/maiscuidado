"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function PatientNav({ patientId }: { patientId: string }) {
  const path = usePathname();
  const base = `/p/${patientId}`;
  const items = [
    { href: base, label: "Início", icon: "🏠", exact: true },
    { href: `${base}/agenda`, label: "Agenda", icon: "📅" },
    { href: `${base}/remedios`, label: "Remédios", icon: "💊" },
    { href: `${base}/assistente`, label: "Assistente", icon: "✨" },
    { href: `${base}/documentos`, label: "Docs", icon: "📄" },
    { href: `${base}/familia`, label: "Família", icon: "👥" },
  ];
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="mx-auto grid max-w-3xl grid-cols-6">
        {items.map((it) => {
          const active = it.exact ? path === it.href : path.startsWith(it.href);
          return (
            <li key={it.href}>
              <Link
                href={it.href}
                className={`flex flex-col items-center gap-0.5 py-2 text-[11px] ${active ? "font-semibold text-brand-700" : "text-stone-500"}`}
              >
                <span className="text-xl">{it.icon}</span>
                {it.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
