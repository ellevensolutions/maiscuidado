"use client";
import { useFormStatus } from "react-dom";

/** Botão de envio que se desabilita enquanto a ação roda (evita toque duplo). */
export function SubmitButton({ children, className = "btn-primary w-full", pendingLabel = "Aguarde..." }: { children: React.ReactNode; className?: string; pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending}>
      {pending ? pendingLabel : children}
    </button>
  );
}
