"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { formatClock, useRecorder } from "@/lib/useRecorder";

/** Evento que o chat do assistente escuta quando a pergunta veio da barra estando na própria tela do chat. */
export const ASK_EVENT = "mc-ask";

/**
 * Barra de acesso rápido, em todas as telas: Início e o botão grande de falar com o assistente.
 * A gravação começa no próprio toque (exigência do iPhone para usar o microfone).
 */
export function VoiceBar({ patientId, simple }: { patientId: string; simple?: boolean }) {
  const rec = useRecorder();
  const router = useRouter();
  const path = usePathname();
  const base = `/p/${patientId}`;
  const [phase, setPhase] = useState<"idle" | "listening" | "understanding" | "error">("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    if (rec.recording) setPhase("listening");
  }, [rec.recording]);

  useEffect(() => {
    if (rec.error) {
      setError(rec.error);
      setPhase("error");
    }
  }, [rec.error]);

  // Parou: transcreve e manda para o assistente
  useEffect(() => {
    if (!rec.blob) return;
    (async () => {
      setPhase("understanding");
      try {
        const form = new FormData();
        const ext = rec.blob!.type.includes("webm") ? "webm" : rec.blob!.type.includes("ogg") ? "ogg" : "m4a";
        form.append("audio", rec.blob!, `pergunta.${ext}`);
        const res = await fetch("/api/transcribe", { method: "POST", body: form });
        const data = (await res.json()) as { text?: string; error?: string };
        if (!res.ok) throw new Error(data.error || "Não entendi o áudio.");
        const text = data.text?.trim();
        if (!text) throw new Error("Não entendi. Tente falar mais perto do celular.");
        setPhase("idle");
        if (path === `${base}/assistente`) window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: text }));
        else router.push(`${base}/assistente?q=${encodeURIComponent(text)}`);
      } catch (e) {
        setError((e as Error).message);
        setPhase("error");
      } finally {
        rec.reset();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.blob]);

  const open = phase !== "idle";

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-40 bg-black/30" onClick={() => phase !== "understanding" && (rec.cancel(), setPhase("idle"))} aria-hidden />
      )}
      <div className="relative z-50 shrink-0 border-t border-stone-200 bg-white" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        {open && (
          <div className="mx-auto max-w-3xl space-y-3 px-4 pt-4" role="dialog" aria-label="Falar com o assistente">
            {phase === "listening" && (
              <>
                <div className="flex items-center justify-center gap-3 text-xl font-bold text-red-600">
                  <span className="inline-block h-4 w-4 animate-pulse rounded-full bg-red-600" />
                  Ouvindo… <span className="tabular-nums">{formatClock(rec.seconds)}</span>
                </div>
                <p className="text-center text-sm text-stone-500">Fale sua pergunta ou o que quer fazer. Quando terminar, toque em Enviar, logo abaixo.</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => (rec.cancel(), setPhase("idle"))} className="btn-secondary flex-col gap-0.5 py-3 text-sm">
                    <span className="text-xl">✕</span>Cancelar
                  </button>
                  <button type="button" onClick={() => rec.restart()} className="btn-secondary flex-col gap-0.5 py-3 text-sm">
                    <span className="text-xl">↺</span>Recomeçar
                  </button>
                </div>
              </>
            )}
            {phase === "understanding" && <p className="py-4 text-center text-lg font-semibold text-brand-700">Entendendo o que você falou…</p>}
            {phase === "error" && (
              <div className="space-y-2">
                <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setPhase("idle")} className="btn-secondary py-3">Fechar</button>
                  <button type="button" onClick={() => rec.start()} className="btn-primary py-3">Tentar de novo</button>
                </div>
              </div>
            )}
          </div>
        )}
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-3 py-2">
          <Link href={base} aria-label="Início" className={`btn-secondary h-14 w-14 shrink-0 p-0 text-2xl ${path === base ? "border-brand-500" : ""}`}>
            🏠
          </Link>
          <button
            type="button"
            onClick={() => (rec.recording ? rec.stop() : rec.start())}
            disabled={phase === "understanding"}
            className={`flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl text-lg font-bold text-white shadow ${rec.recording ? "bg-red-600" : "bg-brand-600"} disabled:opacity-70`}
          >
            <span className="text-2xl">{rec.recording ? "⏹" : "🎙️"}</span>
            {rec.recording ? "Enviar" : simple ? "Falar" : "Falar com o assistente"}
          </button>
        </div>
      </div>
    </>
  );
}
