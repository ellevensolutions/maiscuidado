"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** Formatos aceitos pelo Azure; o iPhone grava em audio/mp4 (AAC). */
function pickMime() {
  if (typeof MediaRecorder === "undefined") return "";
  const options = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
  return options.find((m) => MediaRecorder.isTypeSupported?.(m)) ?? "";
}

export function extFromMime(mime: string) {
  if (mime.includes("mp4") || mime.includes("m4a") || mime.includes("aac")) return "m4a";
  if (mime.includes("webm")) return "webm";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  if (mime.includes("wav")) return "wav";
  return "m4a";
}

export function formatClock(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/*
 * Microfone compartilhado.
 * No iPhone, apps da tela de início não guardam a permissão do microfone entre
 * aberturas, e cada novo pedido de microfone pode mostrar o aviso de novo.
 * Por isso o mesmo microfone é reaproveitado enquanto o app está aberto: o aviso
 * aparece no máximo uma vez por abertura. Ele é desligado 2 minutos depois da
 * última gravação ou quando o app vai para o fundo (some a bolinha laranja).
 */
const KEEP_MS = 2 * 60_000;
let shared: MediaStream | null = null;
let releaseTimer: ReturnType<typeof setTimeout> | null = null;
let hiddenHook = false;

function releaseMic() {
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = null;
  shared?.getTracks().forEach((t) => t.stop());
  shared = null;
}

async function acquireMic() {
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = null;
  if (shared && shared.getAudioTracks().some((t) => t.readyState === "live")) {
    shared.getAudioTracks().forEach((t) => (t.enabled = true));
    return shared;
  }
  shared = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  if (!hiddenHook && typeof document !== "undefined") {
    hiddenHook = true;
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && releaseMic());
  }
  return shared;
}

function releaseMicLater() {
  if (releaseTimer) clearTimeout(releaseTimer);
  shared?.getAudioTracks().forEach((t) => (t.enabled = false));
  releaseTimer = setTimeout(releaseMic, KEEP_MS);
}

/**
 * Gravador de áudio do navegador. Usa 32 kbps (voz): 1 hora ≈ 15 MB.
 */
export function useRecorder() {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wakeLock = useRef<{ release: () => Promise<void> } | null>(null);
  const dropped = useRef(new WeakSet<MediaRecorder>()); // gravações canceladas: não viram áudio

  const cleanup = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    if (streamRef.current) releaseMicLater();
    streamRef.current = null;
    wakeLock.current?.release().catch(() => {});
    wakeLock.current = null;
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const start = useCallback(async () => {
    setError(null);
    setBlob(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Este navegador não permite gravar áudio. Use a opção de enviar arquivo.");
      return false;
    }
    try {
      const stream = await acquireMic();
      streamRef.current = stream;
      const mimeType = pickMime();
      const rec = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000 });
      const mine: Blob[] = [];
      chunks.current = mine;
      rec.ondataavailable = (e) => e.data.size && mine.push(e.data);
      rec.onstop = () => {
        if (dropped.current.has(rec)) return; // cancelada ou recomeçada
        setBlob(new Blob(mine, { type: rec.mimeType || mimeType || "audio/mp4" }));
        if (recRef.current === rec) cleanup();
      };
      rec.start(1000);
      recRef.current = rec;
      setSeconds(0);
      setRecording(true);
      const t0 = Date.now();
      timer.current = setInterval(() => setSeconds((Date.now() - t0) / 1000), 500);
      // Evita que a tela apague durante a gravação (quando suportado)
      try {
        const nav = navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
        wakeLock.current = (await nav.wakeLock?.request("screen")) ?? null;
      } catch {}
      return true;
    } catch {
      setError("Não foi possível acessar o microfone. Libere o microfone para o Mais Cuidados nos ajustes.");
      cleanup();
      return false;
    }
  }, [cleanup]);

  const stop = useCallback(() => {
    if (recRef.current && recRef.current.state !== "inactive") recRef.current.stop();
    setRecording(false);
  }, []);

  /** Para e joga fora o que foi gravado (nada é enviado). */
  const cancel = useCallback(() => {
    const rec = recRef.current;
    if (rec) {
      dropped.current.add(rec);
      if (rec.state !== "inactive") rec.stop();
    }
    recRef.current = null;
    cleanup();
    setRecording(false);
    setSeconds(0);
  }, [cleanup]);

  /** Joga fora e começa a gravar de novo (chamar dentro do toque do botão). */
  const restart = useCallback(async () => {
    cancel();
    return start();
  }, [cancel, start]);

  const reset = useCallback(() => {
    setBlob(null);
    setSeconds(0);
    setError(null);
  }, []);

  return { recording, seconds, blob, error, start, stop, cancel, restart, reset, setError };
}
