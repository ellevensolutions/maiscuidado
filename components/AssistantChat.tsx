"use client";
import { useEffect, useRef, useState } from "react";
import { formatClock, useRecorder } from "@/lib/useRecorder";

type Msg = { role: "user" | "assistant"; content: string };

const SUGGESTIONS = [
  "Qual é a próxima consulta?",
  "Quais remédios estão registrados?",
  "Qual o nome do endocrinologista?",
  "O que o médico disse na última consulta?",
  "Em caso de dor, o que foi orientado?",
  "Quem vai acompanhar a próxima consulta?",
];

function speak(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[*#_`>]/g, ""));
  u.lang = "pt-BR";
  u.rate = 1;
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith("pt-br"));
  if (voice) u.voice = voice;
  window.speechSynthesis.speak(u);
}

export function AssistantChat({ patientId, patientFirstName }: { patientId: string; patientFirstName: string }) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRecorder();
  const endRef = useRef<HTMLDivElement>(null);
  const voiceAsked = useRef(false);

  useEffect(() => {
    try {
      setVoiceOn(localStorage.getItem("mc-voz") === "1");
    } catch {}
  }, []);
  useEffect(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), [messages]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setError(null);
    setInput("");
    const history: Msg[] = [...messages, { role: "user", content: q }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setBusy(true);
    try {
      const res = await fetch(`/api/assistente/${patientId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history }),
      });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Não consegui responder agora.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let answer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        answer += decoder.decode(value, { stream: true });
        setMessages([...history, { role: "assistant", content: answer }]);
      }
      if ((voiceOn || voiceAsked.current) && answer) speak(answer);
    } catch (e) {
      setMessages(history.slice(0, -1));
      setInput(q);
      setError((e as Error).message);
    } finally {
      voiceAsked.current = false;
      setBusy(false);
    }
  }

  // Pergunta por voz: grava, transcreve no servidor e envia
  useEffect(() => {
    if (!rec.blob) return;
    (async () => {
      setTranscribing(true);
      setError(null);
      try {
        const form = new FormData();
        const ext = rec.blob!.type.includes("webm") ? "webm" : rec.blob!.type.includes("ogg") ? "ogg" : "m4a";
        form.append("audio", rec.blob!, `pergunta.${ext}`);
        const res = await fetch("/api/transcribe", { method: "POST", body: form });
        const data = (await res.json()) as { text?: string; error?: string };
        if (!res.ok) throw new Error(data.error || "Não entendi o áudio.");
        if (!data.text) throw new Error("Não entendi o áudio. Tente falar mais perto do celular.");
        voiceAsked.current = true;
        await ask(data.text);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setTranscribing(false);
        rec.reset();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.blob]);

  function toggleVoice() {
    const v = !voiceOn;
    setVoiceOn(v);
    try {
      localStorage.setItem("mc-voz", v ? "1" : "0");
    } catch {}
    if (!v && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }

  return (
    <div className="flex flex-col gap-4">
      {messages.length === 0 ? (
        <div className="space-y-4">
          <div className="card space-y-1">
            <p className="font-semibold">Pergunte sobre o prontuário de {patientFirstName}</p>
            <p className="text-sm text-stone-600">Digite ou toque no microfone e fale. As respostas usam só o que está registrado no app.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border border-stone-300 bg-white px-3 py-2 text-sm hover:border-brand-500">
                {s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {messages.map((m, i) => (
            <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
              <div
                className={
                  m.role === "user"
                    ? "max-w-[85%] rounded-2xl rounded-br-md bg-brand-600 px-4 py-2 text-white"
                    : "max-w-[90%] rounded-2xl rounded-bl-md border border-stone-200 bg-white px-4 py-3"
                }
              >
                {m.content ? (
                  <p className="whitespace-pre-line">{m.content.replace(/\*\*(.+?)\*\*/g, "$1")}</p>
                ) : (
                  <p className="flex gap-1 py-1" aria-label="Pensando">
                    <span className="h-2 w-2 animate-bounce rounded-full bg-stone-400" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-stone-400 [animation-delay:150ms]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-stone-400 [animation-delay:300ms]" />
                  </p>
                )}
                {m.role === "assistant" && m.content && !busy && (
                  <button type="button" onClick={() => speak(m.content)} className="mt-1 text-xs text-stone-400 hover:text-brand-700">
                    🔊 ouvir
                  </button>
                )}
              </div>
            </div>
          ))}
          <div ref={endRef} />
        </div>
      )}

      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {rec.error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{rec.error}</p>}

      <div className="sticky bottom-20 z-10 space-y-2 rounded-2xl border border-stone-200 bg-white p-2 shadow-lg">
        {rec.recording ? (
          <div className="flex items-center gap-3 p-1">
            <span className="flex flex-1 items-center gap-2 font-semibold tabular-nums text-red-600">
              <span className="inline-block h-3 w-3 animate-pulse rounded-full bg-red-600" /> Ouvindo… {formatClock(rec.seconds)}
            </span>
            <button type="button" className="btn-primary px-4 py-2" onClick={rec.stop}>
              Enviar
            </button>
          </div>
        ) : (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
          >
            <button
              type="button"
              aria-label="Perguntar por voz"
              className="btn-secondary h-12 w-12 shrink-0 p-0 text-xl"
              onClick={() => rec.start()}
              disabled={busy || transcribing}
            >
              🎙️
            </button>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  ask(input);
                }
              }}
              rows={1}
              placeholder={transcribing ? "Entendendo o áudio…" : "Escreva sua pergunta"}
              className="input min-h-12 resize-none py-3"
              disabled={busy || transcribing}
            />
            <button type="submit" className="btn-primary h-12 w-12 shrink-0 p-0 text-xl" disabled={busy || transcribing || !input.trim()} aria-label="Enviar">
              ↑
            </button>
          </form>
        )}
        <div className="flex items-center justify-between px-1 text-xs text-stone-500">
          <button type="button" onClick={toggleVoice} className="underline">
            {voiceOn ? "🔊 Ler respostas em voz alta: ligado" : "🔈 Ler respostas em voz alta: desligado"}
          </button>
          {messages.length > 0 && (
            <button type="button" onClick={() => setMessages([])} className="underline" disabled={busy}>
              Nova conversa
            </button>
          )}
        </div>
      </div>

      <p className="text-center text-xs text-stone-500">
        O assistente usa o que está registrado e pode errar. Não substitui o médico. Emergência: ligue 192.
      </p>
    </div>
  );
}
