import "server-only";

/**
 * Transcrição com Azure AI Speech — Fast Transcription (síncrona).
 * Região padrão: brazilsouth (o áudio não sai do Brasil).
 */
export type Transcription = { text: string; durationMs: number; speakers: number };

const API_VERSION = "2024-11-15";

function endpoint() {
  const region = process.env.AZURE_SPEECH_REGION || "brazilsouth";
  return `https://${region}.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=${API_VERSION}`;
}

type Phrase = { text: string; speaker?: number; offsetMilliseconds?: number };
type FastResponse = {
  durationMilliseconds?: number;
  combinedPhrases?: { text: string }[];
  phrases?: Phrase[];
};

async function call(audio: Blob, filename: string, diarize: boolean): Promise<Response> {
  const key = process.env.AZURE_SPEECH_KEY;
  if (!key) throw new Error("Transcrição não configurada (AZURE_SPEECH_KEY).");
  const definition: Record<string, unknown> = { locales: ["pt-BR"], profanityFilterMode: "None" };
  if (diarize) definition.diarization = { enabled: true, maxSpeakers: 4 };
  const form = new FormData();
  form.append("audio", audio, filename);
  form.append("definition", JSON.stringify(definition));
  return fetch(endpoint(), {
    method: "POST",
    headers: { "Ocp-Apim-Subscription-Key": key },
    body: form,
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });
}

/** Transcreve um áudio em pt-BR. Com `diarize`, separa as falas por pessoa ("Pessoa 1: ..."). */
export async function transcribe(audio: Blob, filename: string, diarize = false): Promise<Transcription> {
  let res = await call(audio, filename, diarize);
  // Se a separação por pessoa não for aceita para este áudio, tenta sem ela
  if (!res.ok && diarize && res.status === 400) res = await call(audio, filename, false);
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`Falha na transcrição (${res.status}). ${detail}`);
  }
  const data = (await res.json()) as FastResponse;
  const phrases = data.phrases ?? [];
  const speakers = new Set(phrases.map((p) => p.speaker).filter((s) => s !== undefined)).size;

  let text: string;
  if (diarize && speakers > 1) {
    // Junta frases seguidas da mesma pessoa
    const lines: string[] = [];
    let current: number | undefined;
    for (const p of phrases) {
      if (p.speaker !== current) {
        lines.push(`Pessoa ${p.speaker}: ${p.text}`);
        current = p.speaker;
      } else {
        lines[lines.length - 1] += ` ${p.text}`;
      }
    }
    text = lines.join("\n");
  } else {
    text = (data.combinedPhrases ?? []).map((c) => c.text).join("\n").trim();
  }
  return { text: text.trim(), durationMs: data.durationMilliseconds ?? 0, speakers };
}
