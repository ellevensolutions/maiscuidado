import "server-only";
import { notFound, redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import type { MemberRole } from "./types";

export async function requireUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

/** Garante que o usuário é membro do paciente e devolve o papel. */
export async function requireMember(patientId: string) {
  const { supabase, user } = await requireUser();
  const { data } = await supabase
    .from("patient_members")
    .select("role")
    .eq("patient_id", patientId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!data) notFound();
  const role = data.role as MemberRole;
  return {
    supabase,
    user,
    role,
    full: role !== "companion",
    owner: role === "owner",
  };
}
