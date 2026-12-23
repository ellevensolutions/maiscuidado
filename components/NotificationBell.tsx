"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export const NOTIF_REFRESH_EVENT = "mc-notif-refresh";
const PATIENT_PATH = /^\/p\/([0-9a-f-]{36})(?:\/|$)/i;

/**
 * Sininho da central de notificações (canto superior direito).
 * Conta os avisos não lidos deste paciente; atualiza ao trocar de tela,
 * ao voltar para o app e a cada minuto.
 */
export function NotificationBell() {
  const pathname = usePathname() ?? "";
  const patientId = PATIENT_PATH.exec(pathname)?.[1] ?? null;
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    if (!patientId) return;
    try {
      const { count: c, error } = await createClient()
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("patient_id", patientId)
        .is("read_at", null);
      if (!error) setCount(c ?? 0);
    } catch {
      /* sem rede: mantém o número anterior */
    }
  }, [patientId]);

  useEffect(() => {
    load();
  }, [load, pathname]);

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && load();
    const onRefresh = () => load();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(NOTIF_REFRESH_EVENT, onRefresh);
    const t = setInterval(load, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(NOTIF_REFRESH_EVENT, onRefresh);
      clearInterval(t);
    };
  }, [load]);

  if (!patientId) return null;
  const label = count ? `Notificações: ${count} não lida${count > 1 ? "s" : ""}` : "Notificações";
  return (
    <Link href={`/p/${patientId}/notificacoes`} aria-label={label} className="relative -mr-1 rounded-xl p-2 text-2xl leading-none hover:bg-stone-100 active:bg-stone-200">
      <span aria-hidden>🔔</span>
      {count > 0 && (
        <span className="absolute right-0.5 top-0.5 min-w-5 rounded-full bg-red-600 px-1.5 text-center text-xs font-bold leading-5 text-white">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
