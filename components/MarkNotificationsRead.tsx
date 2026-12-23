"use client";
import { useEffect } from "react";
import { NOTIF_REFRESH_EVENT } from "./NotificationBell";

/** Ao abrir a central, marca como lidos os avisos que estão na tela e zera o sininho. */
export function MarkNotificationsRead({ action }: { action: () => Promise<void> }) {
  useEffect(() => {
    let alive = true;
    action()
      .catch(() => {})
      .finally(() => alive && window.dispatchEvent(new Event(NOTIF_REFRESH_EVENT)));
    return () => {
      alive = false;
    };
  }, [action]);
  return null;
}
