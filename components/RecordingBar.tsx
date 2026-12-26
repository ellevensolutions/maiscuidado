"use client";
import { formatClock } from "@/lib/useRecorder";

const Trash = () => (
  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
  </svg>
);
const Restart = () => (
  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
  </svg>
);
const Send = () => (
  <svg viewBox="0 0 24 24" className="h-7 w-7" fill="currentColor" aria-hidden>
    <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.2 15 12 3.4 13.8z" />
  </svg>
);

/** Alturas fixas dos tracinhos (a animação dá o movimento). */
const BARS = [6, 10, 14, 9, 16, 12, 7, 13, 18, 10, 6, 12, 15, 9, 11, 7, 14, 10];

/**
 * Barra de gravação no padrão do WhatsApp: lixeira (descarta), tempo com ondinha,
 * recomeçar e o botão verde de enviar.
 */
export function RecordingBar({
  seconds,
  onCancel,
  onRestart,
  onSend,
  sendLabel = "Enviar",
}: {
  seconds: number;
  onCancel: () => void;
  onRestart: () => void;
  onSend: () => void;
  sendLabel?: string;
}) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label="Gravando áudio">
      <button type="button" onClick={onCancel} aria-label="Descartar gravação" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-red-600 active:bg-red-50">
        <Trash />
      </button>
      <div className="flex h-12 min-w-0 flex-1 items-center gap-3 rounded-full bg-stone-100 px-4">
        <span className="h-3 w-3 shrink-0 animate-pulse rounded-full bg-red-600" aria-hidden />
        <span className="shrink-0 text-lg font-semibold tabular-nums text-stone-800">{formatClock(seconds)}</span>
        <span className="flex h-6 min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden" aria-hidden>
          {BARS.map((h, i) => (
            <span
              key={i}
              className="w-[3px] shrink-0 animate-pulse rounded-full bg-stone-400"
              style={{ height: h, animationDelay: `${(i % 6) * 0.15}s`, animationDuration: `${0.8 + (i % 4) * 0.2}s` }}
            />
          ))}
        </span>
      </div>
      <button type="button" onClick={onRestart} aria-label="Recomeçar gravação" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-stone-600 active:bg-stone-100">
        <Restart />
      </button>
      <button type="button" onClick={onSend} aria-label={sendLabel} className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white shadow-md active:bg-brand-700">
        <Send />
      </button>
    </div>
  );
}
