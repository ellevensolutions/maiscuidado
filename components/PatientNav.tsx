"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function PatientNav({ patientId, simple }: { patientId: string; simple?: boolean }) {
  const path = usePathname();
  const base = `/p/${patientId}`;
  const items = simple
    ? [
        { href: base, label: "Início", icon: "🏠", exact: true },
        { href: `${base}/remedios`, label: "Remédios", icon: "💊" },
        { href: `${base}/diario`, label: "Como estou", icon: "📓" },
        { href: `${base}/assistente`, label: "Perguntar", icon: "💬" },
      ]
    : [
    { href: base, label: "Início", icon: "🏠", exact: true },
    { href: `${base}/agenda`, label: "Agenda", icon: "📅" },
    { href: `${base}/remedios`, label: "Remédios", icon: "💊" },
    { href: `${base}/assistente`, label: "Assistente", icon: "✨" },
    { href: `${base}/documentos`, label: "Docs", icon: "📄" },
    { href: `${base}/diario`, label: "Diário", icon: "📓" },
      ];
  return (
    <nav
      className="z-30 shrink-0 border-t border-stone-200 bg-white"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className={`mx-auto grid max-w-3xl ${simple ? "grid-cols-4" : "grid-cols-6"}`}>
        {items.map((it) => {
          const active = it.exact ? path === it.href : path.startsWith(it.href);
          return (
            <li key={it.href}>
              <Link
                href={it.href}
                className={`flex flex-col items-center gap-0.5 ${simple ? "py-2.5 text-sm" : "py-2 text-[11px]"} ${active ? "font-semibold text-brand-700" : "text-stone-500"}`}
              >
                <span className={simple ? "text-3xl" : "text-xl"}>{it.icon}</span>
                {it.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
