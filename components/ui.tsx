import Link from "next/link";
import { NotificationBell } from "./NotificationBell";

export function TopBar({ title, back, right }: { title: string; back?: string; right?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/90 backdrop-blur" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-3">
        {back && (
          <Link href={back} aria-label="Voltar" className="-ml-2 rounded-lg px-2 py-1 text-2xl leading-none text-stone-500 hover:bg-stone-100">
            ‹
          </Link>
        )}
        <h1 className="flex-1 truncate text-lg font-bold">{title}</h1>
        {right}
        <NotificationBell />
      </div>
    </header>
  );
}

export function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-500">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-2xl border border-dashed border-stone-300 p-6 text-center text-stone-500">{children}</p>;
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

export function ErrorBox({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{message}</p>;
}

export function Main({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto max-w-3xl space-y-6 px-4 pb-10 pt-4">{children}</main>;
}
