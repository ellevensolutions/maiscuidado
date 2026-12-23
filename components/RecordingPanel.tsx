"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { extFromMime, formatClock, useRecorder } from "@/lib/useRecorder";

export type RecordingView = {
  id: string;
  status: "enviado" | "transcrevendo" | "resumindo" | "pronto" | "erro";
  error: string | null;
  duration_ms: number | null;
  transcript: string | null;
  suggested_summary: string | null;
  suggested_next_steps: string | null;
  suggested_points: { tipo: string; texto: string }[] | null;
  applied_at: string | null;
  created_at: string;
  author: string;
};

type ApplyAction = (fd: FormData) => void | Promise<void>;

const STATUS_TEXT: Record<RecordingView["status"], string> = {
  enviado: "Na fila…",
  transcrevendo: "Transcrevendo o áudio…",
  resumindo: "Claude está resumindo…",
  pronto: "Resumo pronto",
  erro: "Erro",
};

const POINT_ICON: Record<string, string> = { medicamento: "💊", exame: "🧪", encaminhamento: "🩺", retorno: "📅", alerta: "⚠️", outro: "•" };
/** Itens do áudio que podem virar pendência (comprar / agendar). */
const PENDABLE: Record<string, string> = { medicamento: "comprar", exame: "agendar", encaminhamento: "agendar", retorno: "agendar" };

const MAX_MB = 50;

function ReviewCard({
  rec,
  existingSummary,
  existingNextSteps,
  canEditAppointment,
  applyToAppointment,
  applyAsEntry,
  onDelete,
}: {
  rec: RecordingView;
  existingSummary: string | null;
  existingNextSteps: string | null;
  canEditAppointment: boolean;
  applyToAppointment: ApplyAction;
  applyAsEntry: ApplyAction;
  onDelete: () => void;
}) {
  const merge = (old: string | null, add: string | null) => [old?.trim(), add?.trim()].filter(Boolean).join("\n\n");
  const [pending, setPending] = useState(false);

  return (
    <form className="space-y-3" onSubmit={() => setPending(true)}>
      {rec.suggested_points && rec.suggested_points.length > 0 && (
        <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <ul className="space-y-1">
            {rec.suggested_points.map((p, i) =>
              canEditAppointment && PENDABLE[p.tipo] ? (
                <li key={i}>
                  <label className="flex items-start gap-2">
                    <input type="checkbox" name="pend" value={i} defaultChecked className="mt-0.5 h-5 w-5 shrink-0" />
                    <span>
                      {POINT_ICON[p.tipo] ?? "•"} {p.texto}
                    </span>
                  </label>
                </li>
              ) : (
                <li key={i}>
                  {POINT_ICON[p.tipo] ?? "•"} {p.texto}
                </li>
              ),
            )}
          </ul>
          {canEditAppointment && rec.suggested_points.some((p) => PENDABLE[p.tipo]) && (
            <p className="text-xs text-amber-800">Os itens marcados viram pendências (comprar ou agendar) ao salvar, e a família é avisada.</p>
          )}
        </div>
      )}
      <label className="block">
        <span className="label">O que foi dito (revise antes de salvar)</span>
        <textarea name="summary" rows={7} className="input text-sm" defaultValue={canEditAppointment ? merge(existingSummary, rec.suggested_summary) : rec.suggested_summary ?? ""} />
      </label>
      <label className="block">
        <span className="label">Próximos passos</span>
        <textarea name="next_steps" rows={4} className="input text-sm" defaultValue={canEditAppointment ? merge(existingNextSteps, rec.suggested_next_steps) : rec.suggested_next_steps ?? ""} />
      </label>
      <p className="text-xs text-stone-500">
        Gerado automaticamente a partir do áudio. Confira nomes de remédios e doses antes de salvar.
      </p>
      <div className="flex flex-col gap-2">
        {canEditAppointment && (
          <button formAction={applyToAppointment} className="btn-primary w-full" disabled={pending}>
            ✔ Salvar no resumo da consulta
          </button>
        )}
        <button formAction={applyAsEntry} className={`${canEditAppointment ? "btn-secondary" : "btn-primary"} w-full`} disabled={pending}>
          Salvar como anotação
        </button>
        <button type="button" onClick={onDelete} className="text-sm text-stone-400 hover:text-red-600" disabled={pending}>
          Descartar este áudio
        </button>
      </div>
    </form>
  );
}

export function RecordingPanel({
  patientId,
  appointmentId,
  initial,
  existingSummary,
  existingNextSteps,
  canEditAppointment,
  applyActions,
  deleteActions,
}: {
  patientId: string;
  appointmentId: string;
  initial: RecordingView[];
  existingSummary: string | null;
  existingNextSteps: string | null;
  canEditAppointment: boolean;
  applyActions: Record<string, { consulta: ApplyAction; anotacao: ApplyAction }>;
  deleteActions: Record<string, () => Promise<void>>;
}) {
  const supabase = createClient();
  const router = useRouter();
  const rec = useRecorder();
  const fileRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<RecordingView[]>(initial);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => setItems(initial), [initial]);

  useEffect(() => {
    if (!rec.blob) return setPreviewUrl(null);
    const url = URL.createObjectURL(rec.blob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [rec.blob]);

  // Acompanha o processamento das gravações em andamento
  const processingIds = items.filter((i) => ["enviado", "transcrevendo", "resumindo"].includes(i.status)).map((i) => i.id).join(",");
  useEffect(() => {
    if (!processingIds) return;
    const ids = processingIds.split(",");
    const t = setInterval(async () => {
      let finished = false;
      const updates = await Promise.all(
        ids.map(async (id) => {
          const r = await fetch(`/api/recordings/${id}`, { cache: "no-store" });
          return r.ok ? ((await r.json()) as Partial<RecordingView> & { id: string }) : null;
        }),
      );
      setItems((prev) =>
        prev.map((it) => {
          const u = updates.find((x) => x?.id === it.id);
          if (!u) return it;
          if (u.status === "pronto" || u.status === "erro") finished = true;
          return { ...it, ...u };
        }),
      );
      if (finished) router.refresh();
    }, 3000);
    return () => clearInterval(t);
  }, [processingIds, router]);

  async function upload(blob: Blob, nameHint?: string) {
    if (blob.size > MAX_MB * 1024 * 1024) {
      setMsg(`O áudio passa de ${MAX_MB} MB. Grave em partes menores.`);
      return;
    }
    setUploading(true);
    setMsg(null);
    try {
      const mime = blob.type || "audio/mp4";
      const ext = nameHint?.split(".").pop()?.toLowerCase() || extFromMime(mime);
      const path = `${patientId}/${appointmentId}/rec-${crypto.randomUUID()}.${ext}`;
      const up = await supabase.storage.from("documents").upload(path, blob, { contentType: mime, upsert: false });
      if (up.error) throw new Error(up.error.message);
      const res = await fetch("/api/recordings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId, appointmentId, path, mime, size: blob.size }),
      });
      const data = (await res.json()) as { id?: string; error?: string };
      if (!res.ok || !data.id) {
        await supabase.storage.from("documents").remove([path]);
        throw new Error(data.error || "Falha ao enviar o áudio");
      }
      setItems((prev) => [
        ...prev,
        {
          id: data.id!,
          status: "enviado",
          error: null,
          duration_ms: null,
          transcript: null,
          suggested_summary: null,
          suggested_next_steps: null,
          suggested_points: null,
          applied_at: null,
          created_at: new Date().toISOString(),
          author: "Você",
        },
      ]);
      rec.reset();
      setMsg("Áudio enviado. A transcrição leva de alguns segundos a poucos minutos — você recebe uma notificação quando ficar pronta.");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function retry(id: string) {
    const r = await fetch(`/api/recordings/${id}/retry`, { method: "POST" });
    if (r.ok) setItems((prev) => prev.map((it) => (it.id === id ? { ...it, status: "enviado", error: null } : it)));
    else setMsg(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Não foi possível reprocessar.");
  }

  return (
    <div className="space-y-3">
      {items.map((it) => (
        <div key={it.id} className="card space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="font-semibold">
              🎙️ Áudio de {it.author}
              {it.duration_ms ? ` · ${formatClock(it.duration_ms / 1000)}` : ""}
            </span>
            <a href={`/api/recordings/${it.id}/audio`} target="_blank" rel="noreferrer" className="text-brand-700 underline">
              ouvir
            </a>
          </div>

          {it.status !== "pronto" && it.status !== "erro" && (
            <p className="flex items-center gap-2 text-sm text-stone-600">
              <span className="inline-block h-3 w-3 animate-pulse rounded-full bg-brand-500" /> {STATUS_TEXT[it.status]}
            </p>
          )}

          {it.status === "erro" && (
            <div className="space-y-2">
              <p className="rounded-xl bg-red-50 p-2 text-sm text-red-700">{it.error || "Falha ao processar."}</p>
              <button type="button" className="btn-secondary w-full text-sm" onClick={() => retry(it.id)}>
                Tentar de novo
              </button>
            </div>
          )}

          {it.status === "pronto" && !it.applied_at && applyActions[it.id] && (
            <ReviewCard
              rec={it}
              existingSummary={existingSummary}
              existingNextSteps={existingNextSteps}
              canEditAppointment={canEditAppointment}
              applyToAppointment={applyActions[it.id].consulta}
              applyAsEntry={applyActions[it.id].anotacao}
              onDelete={async () => {
                if (!deleteActions[it.id]) return;
                if (!window.confirm("Descartar este áudio e a transcrição?")) return;
                await deleteActions[it.id]();
                setItems((prev) => prev.filter((x) => x.id !== it.id));
              }}
            />
          )}

          {it.status === "pronto" && it.applied_at && <p className="text-sm text-brand-700">✔ Resumo salvo no prontuário.</p>}

          {deleteActions[it.id] && (it.applied_at || it.status === "erro") && (
            <div className="text-right">
              <button
                type="button"
                className="text-xs text-stone-500 hover:text-red-600"
                onClick={async () => {
                  if (!window.confirm("Excluir este áudio e a transcrição? O resumo já salvo na consulta continua.")) return;
                  await deleteActions[it.id]();
                  setItems((prev) => prev.filter((x) => x.id !== it.id));
                }}
              >
                🗑 excluir áudio
              </button>
            </div>
          )}

          {it.transcript && (
            <details className="text-sm">
              <summary className="cursor-pointer text-stone-500">Ver transcrição completa</summary>
              <p className="mt-2 max-h-80 overflow-y-auto whitespace-pre-line rounded-xl bg-stone-50 p-3 text-stone-700">{it.transcript}</p>
            </details>
          )}
        </div>
      ))}

      {/* Gravação */}
      <div className="card space-y-3">
        {!rec.recording && !rec.blob && (
          <>
            <button type="button" className="btn-primary w-full" onClick={() => rec.start()} disabled={uploading}>
              🎙️ Gravar áudio da consulta
            </button>
            <button type="button" className="btn-secondary w-full" onClick={() => fileRef.current?.click()} disabled={uploading}>
              📁 Enviar um áudio já gravado
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm,.aac"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload(f, f.name);
                e.target.value = "";
              }}
            />
            <p className="text-xs text-stone-500">
              Grave a explicação do médico (peça permissão) ou um resumo falado logo depois da consulta. O áudio é transcrito no Brasil e o Claude sugere o resumo para você revisar.
            </p>
          </>
        )}

        {rec.recording && (
          <div className="space-y-3 text-center">
            <p className="flex items-center justify-center gap-2 text-2xl font-bold tabular-nums text-red-600">
              <span className="inline-block h-3 w-3 animate-pulse rounded-full bg-red-600" /> {formatClock(rec.seconds)}
            </p>
            <p className="text-xs text-stone-500">Mantenha o app aberto e a tela ligada durante a gravação.</p>
            <button type="button" className="btn-danger w-full" onClick={rec.stop}>
              ■ Parar gravação
            </button>
          </div>
        )}

        {rec.blob && !rec.recording && (
          <div className="space-y-3">
            {previewUrl && <audio controls src={previewUrl} className="w-full" />}
            <div className="flex gap-2">
              <button type="button" className="btn-secondary flex-1" onClick={rec.reset} disabled={uploading}>
                Descartar
              </button>
              <button type="button" className="btn-primary flex-1" onClick={() => upload(rec.blob!)} disabled={uploading}>
                {uploading ? "Enviando…" : "Enviar e transcrever"}
              </button>
            </div>
          </div>
        )}

        {(rec.error || msg) && <p className="text-sm text-stone-600">{rec.error || msg}</p>}
      </div>
    </div>
  );
}
