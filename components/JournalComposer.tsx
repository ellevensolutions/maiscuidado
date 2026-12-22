"use client";
import { useEffect, useState } from "react";
import { formatClock, useRecorder } from "@/lib/useRecorder";
import { INTENSITIES, MOODS, SYMPTOM_SUGGESTIONS, type Intensity } from "@/lib/journal";

type Organized = { body: string; mood: number | null; symptoms: string[]; intensity: Intensity | null; meds_taken: string[] };

/**
 * Novo relato: falar ou escrever. Depois de falar, o texto aparece e os campos
 * (humor, sintomas, intensidade, remédios) vêm sugeridos para a pessoa conferir.
 */
export function JournalComposer({
  patientId,
  action,
  medNames,
  simple,
}: {
  patientId: string;
  action: (fd: FormData) => void | Promise<void>;
  medNames: string[];
  /** Modo simples: só falar/escrever e o humor; o resto fica em "Mais detalhes". */
  simple?: boolean;
}) {
  const rec = useRecorder();
  const [body, setBody] = useState("");
  const [mood, setMood] = useState<number | null>(null);
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [other, setOther] = useState("");
  const [intensity, setIntensity] = useState<Intensity | null>(null);
  const [meds, setMeds] = useState("");
  const [source, setSource] = useState<"texto" | "voz">("texto");
  const [busy, setBusy] = useState<null | "ouvindo" | "organizando">(null);
  const [error, setError] = useState<string | null>(null);
  const [showWhen, setShowWhen] = useState(false);

  const chips = [...new Set([...SYMPTOM_SUGGESTIONS, ...symptoms])];

  function toggle(s: string) {
    setSymptoms((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));
  }

  async function organize(text: string) {
    setBusy("organizando");
    setError(null);
    try {
      const res = await fetch(`/api/diario/${patientId}/organizar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = (await res.json()) as Organized & { error?: string };
      if (!res.ok) throw new Error(data.error || "Não consegui organizar. Preencha os campos abaixo.");
      setBody(data.body || text);
      if (data.mood) setMood(data.mood);
      if (data.symptoms?.length) setSymptoms((cur) => [...new Set([...cur, ...data.symptoms])]);
      if (data.intensity) setIntensity(data.intensity);
      if (data.meds_taken?.length) setMeds((cur) => [...new Set([...cur.split(",").map((s) => s.trim()).filter(Boolean), ...data.meds_taken])].join(", "));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // Falou: transcreve e já sugere os campos
  useEffect(() => {
    if (!rec.blob) return;
    (async () => {
      setBusy("ouvindo");
      setError(null);
      try {
        const form = new FormData();
        const ext = rec.blob!.type.includes("webm") ? "webm" : rec.blob!.type.includes("ogg") ? "ogg" : "m4a";
        form.append("audio", rec.blob!, `relato.${ext}`);
        const res = await fetch("/api/transcribe", { method: "POST", body: form });
        const data = (await res.json()) as { text?: string; error?: string };
        if (!res.ok) throw new Error(data.error || "Não entendi o áudio.");
        if (!data.text) throw new Error("Não entendi o áudio. Tente falar mais perto do celular.");
        const text = body.trim() ? `${body.trim()} ${data.text}` : data.text;
        setBody(text);
        setSource("voz");
        await organize(text);
      } catch (e) {
        setError((e as Error).message);
        setBusy(null);
      } finally {
        rec.reset();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.blob]);

  return (
    <form action={action} className="card space-y-4">
      <div className="space-y-2">
        <div className="font-semibold">Como você está? Conte com suas palavras.</div>
        {rec.recording ? (
          <div className="space-y-2">
            <button type="button" onClick={rec.stop} className="btn-primary w-full gap-2 py-4 text-lg">
              ⏹️ Parar e usar · {formatClock(rec.seconds)}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={rec.cancel} className="btn-secondary py-2">✕ Cancelar</button>
              <button type="button" onClick={() => rec.restart()} className="btn-secondary py-2">↺ Recomeçar</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => rec.start()} disabled={!!busy} className="btn-primary w-full gap-2 py-4 text-lg">
            🎙️ {busy === "ouvindo" ? "Ouvindo o áudio…" : busy === "organizando" ? "Organizando…" : "Falar o relato"}
          </button>
        )}
        {(rec.error || error) && <p className="text-sm text-red-700">{rec.error || error}</p>}
        <textarea
          name="body"
          required
          rows={4}
          maxLength={4000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="input"
          placeholder="Ex.: Hoje acordei com tontura forte e precisei tomar o Meclin."
        />
        {body.trim() && !busy && !simple && (
          <button type="button" onClick={() => organize(body)} className="btn-secondary w-full py-2 text-sm">
            ✨ Preencher os campos a partir do texto
          </button>
        )}
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Como se sente</legend>
        <div className="grid grid-cols-5 gap-1">
          {MOODS.map((m) => (
            <button
              key={m.value}
              type="button"
              onClick={() => setMood(mood === m.value ? null : m.value)}
              aria-pressed={mood === m.value}
              className={`flex flex-col items-center rounded-xl border px-1 py-2 text-[11px] ${mood === m.value ? "border-brand-500 bg-brand-50 font-semibold text-brand-700" : "border-stone-200 bg-white text-stone-600"}`}
            >
              <span className="text-2xl">{m.emoji}</span>
              {m.label}
            </button>
          ))}
        </div>
        <input type="hidden" name="mood" value={mood ?? ""} />
      </fieldset>

      <Details simple={simple}>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Sintomas</legend>
        <div className="flex flex-wrap gap-2">
          {chips.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => toggle(s)}
              aria-pressed={symptoms.includes(s)}
              className={`rounded-full border px-3 py-1 text-sm ${symptoms.includes(s) ? "border-brand-500 bg-brand-50 font-semibold text-brand-700" : "border-stone-200 bg-white text-stone-600"}`}
            >
              {s}
            </button>
          ))}
        </div>
        {symptoms.map((s) => (
          <input key={s} type="hidden" name="symptoms" value={s} />
        ))}
        <input name="symptoms_other" value={other} onChange={(e) => setOther(e.target.value)} className="input" placeholder="Outro sintoma (separe por vírgula)" />
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Intensidade</legend>
        <div className="grid grid-cols-3 gap-2">
          {INTENSITIES.map((i) => (
            <button
              key={i.value}
              type="button"
              onClick={() => setIntensity(intensity === i.value ? null : i.value)}
              aria-pressed={intensity === i.value}
              className={`rounded-xl border py-2 text-sm ${intensity === i.value ? (i.value === "forte" ? "border-red-400 bg-red-50 font-semibold text-red-700" : "border-brand-500 bg-brand-50 font-semibold text-brand-700") : "border-stone-200 bg-white text-stone-600"}`}
            >
              {i.label}
            </button>
          ))}
        </div>
        <input type="hidden" name="intensity" value={intensity ?? ""} />
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Precisou tomar algum remédio?</legend>
        {medNames.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {medNames.map((n) => {
              const on = meds.split(",").map((s) => s.trim().toLowerCase()).includes(n.toLowerCase());
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    const list = meds.split(",").map((s) => s.trim()).filter(Boolean);
                    setMeds((on ? list.filter((x) => x.toLowerCase() !== n.toLowerCase()) : [...list, n]).join(", "));
                  }}
                  className={`rounded-full border px-3 py-1 text-sm ${on ? "border-brand-500 bg-brand-50 font-semibold text-brand-700" : "border-stone-200 bg-white text-stone-600"}`}
                >
                  💊 {n}
                </button>
              );
            })}
          </div>
        )}
        <input name="meds_taken" value={meds} onChange={(e) => setMeds(e.target.value)} className="input" placeholder="Nome do remédio (separe por vírgula)" />
      </fieldset>

      <div className="space-y-2">
        {showWhen ? (
          <label className="block space-y-1">
            <span className="text-sm font-semibold">Quando aconteceu</span>
            <input type="datetime-local" name="occurred_at" className="input" />
          </label>
        ) : (
          <button type="button" onClick={() => setShowWhen(true)} className="text-sm font-medium text-brand-700">
            🕒 Aconteceu em outro horário?
          </button>
        )}
      </div>

      </Details>

      <input type="hidden" name="source" value={source} />
      <button className="btn-primary w-full py-3 text-base" disabled={!!busy || rec.recording}>
        Salvar relato
      </button>
      <p className="text-center text-xs text-stone-500">A família recebe um aviso. Em caso de urgência, ligue 192.</p>
    </form>
  );
}

/** No modo simples, os campos extras ficam recolhidos (e continuam sendo enviados). */
function Details({ simple, children }: { simple?: boolean; children: React.ReactNode }) {
  if (!simple) return <>{children}</>;
  return (
    <details className="rounded-xl border border-stone-200 bg-stone-50 p-3">
      <summary className="cursor-pointer text-base font-medium text-stone-600">Mais detalhes (não precisa preencher)</summary>
      <div className="mt-3 space-y-4">{children}</div>
    </details>
  );
}
