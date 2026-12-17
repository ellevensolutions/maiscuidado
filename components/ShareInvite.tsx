"use client";
import { useState } from "react";

export function ShareInvite({ url, patientName, roleLabel }: { url: string; patientName: string; roleLabel: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Olá! Te convidei para acompanhar ${patientName} no Mais Cuidados (${roleLabel}). Acesse: ${url}`;
  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: "Convite Mais Cuidados", text, url });
        return;
      } catch {}
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
  }
  return (
    <div className="flex flex-wrap gap-2">
      <a className="btn-primary flex-1 text-sm" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
        Enviar pelo WhatsApp
      </a>
      <button type="button" className="btn-secondary flex-1 text-sm" onClick={share}>
        {copied ? "Link copiado ✓" : "Compartilhar / copiar link"}
      </button>
    </div>
  );
}
