import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import type { MemberRole } from "./types";

export type SessionUser = { id: string; email: string | null };

/**
 * Usuário da sessão. `getClaims()` confere o token localmente (chaves de assinatura
 * do Supabase, em cache), sem ida ao servidor de autenticação a cada página.
 * `cache()` faz layout e página da mesma navegação reaproveitarem o resultado.
 * As permissões de verdade continuam no banco (RLS).
 */
export const requireUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect("/login");
  const user: SessionUser = { id: claims.sub, email: (claims.email as string | undefined) ?? null };
  return { supabase, user };
});

/** Garante que o usuário é membro do paciente e devolve o papel (uma consulta por navegação). */
export const requireMember = cache(async (patientId: string) => {
  const { supabase, user } = await requireUser();
  const { data } = await supabase
    .from("patient_members")
    .select("*") // inclui simple_mode quando a migração 0008 já foi rodada
    .eq("patient_id", patientId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!data) notFound();
  const role = data.role as MemberRole;
  const pref = (data as { simple_mode?: boolean | null }).simple_mode;
  return {
    supabase,
    user,
    role,
    full: role !== "companion",
    owner: role === "owner",
    /** Modo simples: letras maiores e só o essencial. Automático para o papel Paciente. */
    simple: pref ?? role === "patient",
  };
});
