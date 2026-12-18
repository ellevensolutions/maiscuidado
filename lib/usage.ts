import "server-only";
import { createAdminClient } from "./supabase/admin";

export type UsageKind = "assistente" | "transcricao" | "resumo";

const LIMITS: Record<UsageKind, number> = {
  assistente: Number(process.env.AI_DAILY_LIMIT_ASSISTANT || 60),
  transcricao: Number(process.env.AI_DAILY_LIMIT_TRANSCRIPTION || 30),
  resumo: Number(process.env.AI_DAILY_LIMIT_TRANSCRIPTION || 30),
};

/** true se a pessoa ainda pode usar este recurso nas últimas 24h. */
export async function withinDailyLimit(userId: string, kind: UsageKind) {
  const admin = createAdminClient();
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { count } = await admin
    .from("ai_usage")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("kind", kind)
    .gte("created_at", since);
  return (count ?? 0) < LIMITS[kind];
}

export async function logUsage(row: {
  user_id: string;
  patient_id?: string | null;
  kind: UsageKind;
  input_tokens?: number;
  output_tokens?: number;
  audio_ms?: number;
}) {
  try {
    await createAdminClient().from("ai_usage").insert(row);
  } catch (e) {
    console.error("logUsage", e);
  }
}
