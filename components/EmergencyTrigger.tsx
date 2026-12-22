"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Result = { ok: true; id: string; sent: number; people?: number; repeated: boolean } | { ok: false; error: string };

function getLocation(): Promise<{ lat: number; lng: number; accuracy: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 6000); // não segura o alerta esperando o GPS
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(timer);
        resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy });
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 5500, maximumAge: 60_000 },
    );
  });
}

/**
 * O botão Emergência do Início já é o primeiro toque: aqui o segundo toque envia.
 * A localização vai junto se o celular permitir (sem esperar mais de 6 s pelo GPS).
 */
export function EmergencyTrigger({ patientId, send }: { patientId: string; send: (loc: { lat: number; lng: number; accuracy: number } | null) => Promise<Result> }) {
  const router = useRouter();
  const [step, setStep] = useState<"confirm" | "sending" | "error">("confirm");
  const [error, setError] = useState("");

  async function go() {
    setStep("sending");
    const loc = await getLocation();
    const r = await send(loc);
    if (r.ok) router.push(`/p/${patientId}/emergencia/${r.id}?enviado=${r.repeated ? "repetido" : r.sent}`);
    else {
      setError(r.error);
      setStep("error");
    }
  }

  return (
    <div className="space-y-3 rounded-3xl border-2 border-red-300 bg-red-50 p-4">
      <p className="text-center text-xl font-bold text-red-800">Avisar todos da família agora?</p>
      <button
        type="button"
        onClick={go}
        disabled={step === "sending"}
        className="w-full rounded-2xl bg-red-600 py-5 text-2xl font-bold text-white disabled:opacity-70"
      >
        {step === "sending" ? "Enviando…" : "🆘 Sim, pedir ajuda"}
      </button>
      {step === "error" && <p className="rounded-xl bg-white p-3 text-sm text-red-700">{error} Tente de novo ou ligue 192.</p>}
      <button type="button" onClick={() => router.push(`/p/${patientId}`)} disabled={step === "sending"} className="btn-secondary w-full py-3 text-lg">
        Cancelar
      </button>
    </div>
  );
}
