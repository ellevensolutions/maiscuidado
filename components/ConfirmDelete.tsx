"use client";
import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";

function Inner({ armed, label, confirmLabel, compact }: { armed: boolean; label: string; confirmLabel: string; compact?: boolean }) {
  const { pending } = useFormStatus();
  if (pending) return <span className="text-xs text-stone-500">Excluindo…</span>;
  return armed ? (
    <button className={compact ? "rounded-lg bg-red-600 px-2 py-1 text-xs font-semibold text-white" : "btn-danger w-full bg-red-600 text-white hover:bg-red-700"}>
      {confirmLabel}
    </button>
  ) : (
    <button type="button" data-arm className={compact ? "text-xs text-stone-500 hover:text-red-600" : "btn-danger w-full"}>
      {label}
    </button>
  );
}

/**
 * Botão de excluir em dois toques: o primeiro mostra "Confirmar exclusão",
 * o segundo envia. Volta ao normal sozinho depois de alguns segundos.
 */
export function ConfirmDelete({
  action,
  label = "🗑 Excluir",
  confirmLabel = "Confirmar exclusão",
  compact = false,
}: {
  action: () => void | Promise<void>;
  label?: string;
  confirmLabel?: string;
  compact?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <form
      action={action}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("[data-arm]")) setArmed(true);
      }}
    >
      <Inner armed={armed} label={label} confirmLabel={confirmLabel} compact={compact} />
    </form>
  );
}
