import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { personName } from "./labels";

/** Nomes curtos (primeiro nome) das pessoas do prontuário, por id. */
export async function memberNames(supabase: SupabaseClient, patientId: string) {
  const { data } = await supabase.from("patient_members").select("user_id, profiles(full_name, email)").eq("patient_id", patientId);
  return new Map(
    ((data ?? []) as unknown as { user_id: string; profiles: { full_name: string | null; email: string | null } | null }[]).map((m) => [
      m.user_id,
      personName(m.profiles).split(" ")[0],
    ]),
  );
}
