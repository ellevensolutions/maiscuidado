"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { formatClock, useRecorder } from "@/lib/useRecorder";
import { ASK_EVENT } from "@/components/VoiceBar";

type Preview = { title: string; lines: string[] };
type Proposal = {
  id: string;
  name: string;
  input: Record<string, unknown>;
  preview: Preview;
  status: "pending" | "running" | "done" | "discarded" | "error";
  result?: { message?: string; error?: string; url?: string; inviteUrl?: string };
};
type Msg = {
  role: "user" | "assistant";
  content: string;
  files?: File[]; // anexos enviados nesta mensagem (para guardar ao confirmar)
  stored?: boolean; // anexos que já estão guardados no prontuário (não guardar de novo)
  proposals?: Proposal[];
};

const SUGGESTIONS = [
  "Qual é a próxima consulta?",
  "Agende cardiologista terça que vem às 14h, a Ana leva",
  "Anote na última consulta que a pressão estava 13 por 8",
  "Acrescente na ficha: alergia a dipirona",
  "O que o médico disse na última consulta?",
  "Em caso de dor, o que foi orientado?",
];

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_PDF_BYTES = 6 * 1024 * 1024;

function speak(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[*#_`>]/g, ""));
  u.lang = "pt-BR";
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith("pt-br"));
  if (voice) u.voice = voice;
  window.speechSynthesis.speak(u);
}

function safeName(name: string) {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80);
}

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = reject;
    r.readAsDataURL(blob);
  });

/** Reduz fotos para no máx. 1600 px (JPEG) antes de mandar para o Claude ler. */
async function imageForAI(file: File): Promise<{ media_type: string; data: string }> {
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), "image/jpeg", 0.85));
    return { media_type: "image/jpeg", data: await toBase64(blob) };
  } catch {
    if (!IMAGE_TYPES.includes(file.type)) throw new Error(`Não consegui ler a imagem ${file.name}.`);
    return { media_type: file.type, data: await toBase64(file) };
  }
}

/** Versão em texto da conversa para o histórico (sem arquivos). */
function historyText(m: Msg) {
  let text = m.content;
  if (m.files?.length) text = `[${m.stored ? "Receita já guardada" : "Anexou"}: ${m.files.map((f) => f.name).join(", ")}]\n${text}`;
  for (const p of m.proposals ?? []) {
    if (p.status === "done") text += `\n[Confirmado e salvo pela pessoa: ${p.preview.title}]`;
    else if (p.status === "discarded") text += `\n[Descartado pela pessoa: ${p.preview.title}]`;
    else if (p.status === "error") text += `\n[Falhou ao salvar: ${p.preview.title} — ${p.result?.error ?? ""}]`;
    else text += `\n[Aguardando confirmação: ${p.preview.title}]`;
  }
  return text.trim() || "(sem texto)";
}

function ProposalCard({ p, onConfirm, onDiscard }: { p: Proposal; onConfirm: () => void; onDiscard: () => void }) {
  const done = p.status === "done";
  return (
    <div className={`rounded-2xl border p-3 ${done ? "border-brand-500 bg-brand-50" : p.status === "discarded" ? "border-stone-200 bg-stone-50 opacity-60" : "border-amber-300 bg-amber-50"}`}>
      <p className="font-semibold leading-tight">{p.preview.title}</p>
      {p.preview.lines.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-sm text-stone-700">
          {p.preview.lines.map((l, i) => (
            <li key={i} className="whitespace-pre-line">
              {l}
            </li>
          ))}
        </ul>
      )}
      {p.status === "pending" && (
        <div className="mt-3 flex gap-2">
          <button type="button" className="btn-secondary flex-1 py-2 text-sm" onClick={onDiscard}>
            Descartar
          </button>
          <button type="button" className="btn-primary flex-1 py-2 text-sm" onClick={onConfirm}>
            ✔ Confirmar
          </button>
        </div>
      )}
      {p.status === "running" && <p className="mt-2 text-sm text-stone-600">Salvando…</p>}
      {done && (
        <div className="mt-2 space-y-2 text-sm">
          <p className="text-brand-700">
            ✔ {p.result?.message}{" "}
            {p.result?.url && (
              <Link href={p.result.url} className="underline">
                abrir
              </Link>
            )}
          </p>
          {p.result?.inviteUrl && (
            <a
              className="btn-primary w-full py-2 text-sm"
              target="_blank"
              rel="noreferrer"
              href={`https://wa.me/?text=${encodeURIComponent(`Olá! Te convidei para o Mais Cuidados. Acesse: ${p.result.inviteUrl}`)}`}
            >
              Enviar convite pelo WhatsApp
            </a>
          )}
        </div>
      )}
      {p.status === "discarded" && <p className="mt-1 text-sm text-stone-500">Descartado.</p>}
      {p.status === "error" && (
        <div className="mt-2 space-y-2">
          <p className="text-sm text-red-700">{p.result?.error}</p>
          <button type="button" className="btn-secondary w-full py-2 text-sm" onClick={onConfirm}>
            Tentar de novo
          </button>
        </div>
      )}
    </div>
  );
}

const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" };

export function AssistantChat({
  patientId,
  patientFirstName,
  initialDocs = [],
  initialQuestion,
}: {
  patientId: string;
  patientFirstName: string;
  initialDocs?: { id: string; title: string; mime_type: string | null }[];
  /** Pergunta falada na barra de acesso rápido (já transcrita). */
  initialQuestion?: string;
}) {
  const supabase = createClient();
  const router = useRouter();
  const autoStarted = useRef(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRecorder();
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const voiceAsked = useRef(false);
  const messagesRef = useRef<Msg[]>([]);
  messagesRef.current = messages;

  useEffect(() => {
    try {
      setVoiceOn(localStorage.getItem("mc-voz") === "1");
    } catch {}
  }, []);
  useEffect(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), [messages]);

  const updateProposal = (mi: number, pid: string, patch: Partial<Proposal>) =>
    setMessages((prev) =>
      prev.map((m, i) => (i === mi ? { ...m, proposals: m.proposals?.map((p) => (p.id === pid ? { ...p, ...patch } : p)) } : m)),
    );

  async function ask(question: string, opts?: { files?: File[]; stored?: boolean }) {
    const q = question.trim();
    const sending = opts?.files ?? files;
    if ((!q && !sending.length) || busy) return;
    setError(null);
    setInput("");
    if (!opts?.files) setFiles([]);
    setBusy(true);

    const userMsg: Msg = { role: "user", content: q, files: sending.length ? sending : undefined, stored: opts?.stored };
    const base = [...messagesRef.current, userMsg];
    const ai: Msg = { role: "assistant", content: "", proposals: [] };
    setMessages([...base, ai]);
    const aiIndex = base.length;

    try {
      const attachments = await Promise.all(
        sending.map(async (f) => {
          if (f.type === "application/pdf") {
            if (f.size > MAX_PDF_BYTES) throw new Error(`O PDF "${f.name}" passa de 6 MB.`);
            return { name: f.name, media_type: "application/pdf", data: await toBase64(f) };
          }
          return { name: f.name, ...(await imageForAI(f)) };
        }),
      );

      const res = await fetch(`/api/assistente/${patientId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: base.map((m) => ({ role: m.role, content: m === userMsg ? q : historyText(m) })),
          attachments,
        }),
      });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Não consegui responder agora.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let text = "";
      const proposals: Proposal[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line) as { t: string; d?: string } & Partial<Proposal>;
          if (ev.t === "text") text += ev.d ?? "";
          else if (ev.t === "proposal") {
            // Receita que já está no prontuário: não guardar de novo
            if (opts?.stored && ev.name === "anexar_documento") continue;
            proposals.push({ id: ev.id!, name: ev.name!, input: ev.input!, preview: ev.preview!, status: "pending" });
          }
          else if (ev.t === "error") text += `\n\n${ev.d}`;
        }
        setMessages((prev) => prev.map((m, i) => (i === aiIndex ? { ...m, content: text, proposals: [...proposals] } : m)));
      }
      if ((voiceOn || voiceAsked.current) && text) speak(text);
    } catch (e) {
      setMessages(base.slice(0, -1));
      setInput(q);
      if (!opts?.stored) setFiles(sending);
      setError((e as Error).message);
    } finally {
      voiceAsked.current = false;
      setBusy(false);
    }
  }

  async function confirm(mi: number, p: Proposal) {
    updateProposal(mi, p.id, { status: "running", result: undefined });
    let uploadedPath: string | null = null;
    try {
      let upload: { path: string; mime: string | null; size: number | null } | undefined;
      if (p.name === "anexar_documento") {
        const file = messagesRef.current[mi - 1]?.files?.[Number(p.input.anexo) - 1];
        if (!file) throw new Error("Arquivo não encontrado. Anexe de novo.");
        const folder = typeof p.input.compromisso_id === "string" && p.input.compromisso_id ? p.input.compromisso_id : "geral";
        const path = `${patientId}/${folder}/${crypto.randomUUID()}-${safeName(file.name)}`;
        const up = await supabase.storage.from("documents").upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
        if (up.error) throw new Error(up.error.message);
        uploadedPath = path;
        upload = { path, mime: file.type || null, size: file.size };
      }
      const res = await fetch(`/api/assistente/${patientId}/executar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: p.name, input: p.input, upload }),
      });
      const data = (await res.json()) as { ok: boolean; message?: string; error?: string; url?: string; inviteUrl?: string };
      if (!data.ok) throw new Error(data.error || "Não foi possível salvar.");
      updateProposal(mi, p.id, { status: "done", result: data });
      router.refresh(); // as outras abas mostram o que acabou de ser salvo
    } catch (e) {
      if (uploadedPath) await supabase.storage.from("documents").remove([uploadedPath]);
      updateProposal(mi, p.id, { status: "error", result: { error: (e as Error).message } });
    }
  }

  // Aberto a partir de "Ler receita e cadastrar remédios": carrega o arquivo e pede ao assistente
  useEffect(() => {
    if (autoStarted.current || !initialDocs.length) return;
    autoStarted.current = true;
    router.replace(`/p/${patientId}/assistente`, { scroll: false });
    (async () => {
      try {
        const loaded = await Promise.all(
          initialDocs.map(async (d) => {
            const res = await fetch(`/api/documentos/${d.id}`);
            if (!res.ok) throw new Error(`Não consegui abrir "${d.title}".`);
            const blob = await res.blob();
            const type = blob.type || d.mime_type || "application/octet-stream";
            const ext = EXT[type] ?? type.split("/")[1] ?? "bin";
            return new File([blob], `${d.title.replace(/[\\/:*?"<>|]+/g, " ").trim()}.${ext}`, { type });
          }),
        );
        const titles = initialDocs.map((d) => `"${d.title}"`).join(", ");
        await ask(
          `Esta receita médica já está guardada no prontuário (${titles}). Leia, me diga o que está prescrito e cadastre os remédios com os alertas de horário.`,
          { files: loaded, stored: true },
        );
      } catch (e) {
        setError((e as Error).message);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pergunta feita pela barra de acesso rápido em outra tela (?q=) ou nesta mesma tela (evento)
  const askedFromBar = useRef(false);
  useEffect(() => {
    if (askedFromBar.current || !initialQuestion?.trim()) return;
    askedFromBar.current = true;
    router.replace(`/p/${patientId}/assistente`, { scroll: false });
    voiceAsked.current = true;
    ask(initialQuestion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const askRef = useRef(ask);
  askRef.current = ask;
  useEffect(() => {
    const onAsk = (e: Event) => {
      const text = (e as CustomEvent<string>).detail;
      if (!text) return;
      voiceAsked.current = true;
      askRef.current(text);
    };
    window.addEventListener(ASK_EVENT, onAsk);
    return () => window.removeEventListener(ASK_EVENT, onAsk);
  }, []);

  // Pergunta por voz: grava, transcreve e envia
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

  function addFiles(list: FileList | null) {
    const accepted = Array.from(list ?? []).filter((f) => f.type === "application/pdf" || f.type.startsWith("image/"));
    if (accepted.length < (list?.length ?? 0)) setError("Envie fotos ou PDFs.");
    setFiles((prev) => [...prev, ...accepted].slice(0, 4));
  }

  return (
    <div className="flex flex-col gap-4">
      {messages.length === 0 ? (
        <div className="space-y-4">
          <div className="card space-y-1">
            <p className="font-semibold">Pergunte ou peça algo sobre o prontuário de {patientFirstName}</p>
            <p className="text-sm text-stone-600">
              Fale, digite ou envie a foto de um pedido médico, receita ou exame. O assistente prepara e você confirma antes de salvar.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border border-stone-300 bg-white px-3 py-2 text-left text-sm hover:border-brand-500">
                {s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {messages.map((m, i) => (
            <div key={i} className={m.role === "user" ? "flex justify-end" : "flex flex-col items-start gap-2"}>
              {m.role === "user" ? (
                <div className="max-w-[85%] space-y-1 rounded-2xl rounded-br-md bg-brand-600 px-4 py-2 text-white">
                  {m.files?.map((f, k) => (
                    <p key={k} className="text-sm opacity-90">
                      📎 {f.name}
                    </p>
                  ))}
                  {m.content && <p className="whitespace-pre-line">{m.content}</p>}
                </div>
              ) : (
                <>
                  {(m.content || !m.proposals?.length) && (
                    <div className="max-w-[90%] rounded-2xl rounded-bl-md border border-stone-200 bg-white px-4 py-3">
                      {m.content ? (
                        <p className="whitespace-pre-line">{m.content.replace(/\*\*(.+?)\*\*/g, "$1")}</p>
                      ) : (
                        <p className="flex gap-1 py-1" aria-label="Pensando">
                          <span className="h-2 w-2 animate-bounce rounded-full bg-stone-400" />
                          <span className="h-2 w-2 animate-bounce rounded-full bg-stone-400 [animation-delay:150ms]" />
                          <span className="h-2 w-2 animate-bounce rounded-full bg-stone-400 [animation-delay:300ms]" />
                        </p>
                      )}
                      {m.content && !(busy && i === messages.length - 1) && (
                        <button type="button" onClick={() => speak(m.content)} className="mt-1 text-xs text-stone-400 hover:text-brand-700">
                          🔊 ouvir
                        </button>
                      )}
                    </div>
                  )}
                  {m.proposals && m.proposals.length > 0 && (
                    <div className="w-full max-w-[95%] space-y-2">
                      {m.proposals.map((p) => (
                        <ProposalCard key={p.id} p={p} onConfirm={() => confirm(i, p)} onDiscard={() => updateProposal(i, p.id, { status: "discarded" })} />
                      ))}
                      {m.proposals.filter((p) => p.status === "pending").length > 1 && (
                        <button
                          type="button"
                          className="btn-primary w-full py-2 text-sm"
                          onClick={() => m.proposals!.filter((p) => p.status === "pending").forEach((p) => confirm(i, p))}
                        >
                          ✔ Confirmar tudo ({m.proposals.filter((p) => p.status === "pending").length})
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          ))}
          <div ref={endRef} />
        </div>
      )}

      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {rec.error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{rec.error}</p>}

      <div className="sticky bottom-2 z-10 space-y-2 rounded-2xl border border-stone-200 bg-white p-2 shadow-lg">
        {files.length > 0 && (
          <div className="flex flex-wrap gap-2 px-1">
            {files.map((f, k) => (
              <span key={k} className="chip gap-1 py-1">
                📎 {f.name.length > 24 ? f.name.slice(0, 22) + "…" : f.name}
                <button type="button" aria-label="Remover" onClick={() => setFiles((prev) => prev.filter((_, j) => j !== k))} className="ml-1 text-stone-500">
                  ✕
                </button>
              </span>
            ))}
          </div>
        )}
        {rec.recording ? (
          <div className="flex items-center gap-3 p-1">
            <span className="flex flex-1 items-center gap-2 font-semibold tabular-nums text-red-600">
              <span className="inline-block h-3 w-3 animate-pulse rounded-full bg-red-600" /> Ouvindo… {formatClock(rec.seconds)}
            </span>
            <button type="button" className="btn-secondary px-3 py-2" onClick={rec.cancel} aria-label="Cancelar">
              ✕
            </button>
            <button type="button" className="btn-secondary px-3 py-2" onClick={() => rec.restart()} aria-label="Recomeçar">
              ↺
            </button>
            <button type="button" className="btn-primary px-4 py-2" onClick={rec.stop}>
              ⏹ Enviar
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
            <button type="button" aria-label="Anexar foto ou PDF" className="btn-secondary h-12 w-10 shrink-0 p-0 text-lg" onClick={() => fileRef.current?.click()} disabled={busy}>
              📎
            </button>
            <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
            <button type="button" aria-label="Falar" className="btn-secondary h-12 w-10 shrink-0 p-0 text-lg" onClick={() => rec.start()} disabled={busy || transcribing}>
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
              placeholder={transcribing ? "Entendendo o áudio…" : files.length ? "O que fazer com o anexo? (opcional)" : "Pergunte ou peça algo"}
              className="input min-h-12 resize-none py-3"
              disabled={busy || transcribing}
            />
            <button type="submit" className="btn-primary h-12 w-11 shrink-0 p-0 text-xl" disabled={busy || transcribing || (!input.trim() && !files.length)} aria-label="Enviar">
              ↑
            </button>
          </form>
        )}
        <div className="flex items-center justify-between px-1 text-xs text-stone-500">
          <button type="button" onClick={toggleVoice} className="underline">
            {voiceOn ? "🔊 Ler respostas: ligado" : "🔈 Ler respostas: desligado"}
          </button>
          {messages.length > 0 && (
            <button type="button" onClick={() => setMessages([])} className="underline" disabled={busy}>
              Nova conversa
            </button>
          )}
        </div>
      </div>

      <p className="text-center text-xs text-stone-500">
        O assistente usa o que está registrado e pode errar: confira antes de confirmar. Não substitui o médico. Emergência: ligue 192.
      </p>
    </div>
  );
}
