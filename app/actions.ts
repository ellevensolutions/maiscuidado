"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/access";

export async function createPatient(formData: FormData) {
  const { supabase } = await requireUser();
  const name = String(formData.get("full_name") || "").trim();
  if (!name) redirect("/?erro=" + encodeURIComponent("Informe o nome."));
  const birth = String(formData.get("birth_date") || "") || null;
  const relationship = String(formData.get("relationship") || "").trim() || null;
  const { data, error } = await supabase.rpc("create_patient", {
    p_full_name: name,
    p_birth_date: birth,
    p_relationship: relationship,
  });
  if (error) redirect("/?erro=" + encodeURIComponent(error.message));
  redirect(`/p/${data}`);
}

export async function updateProfile(formData: FormData) {
  const { supabase, user } = await requireUser();
  const full_name = String(formData.get("full_name") || "").trim() || null;
  const phone = String(formData.get("phone") || "").trim() || null;
  await supabase.from("profiles").update({ full_name, phone }).eq("id", user.id);
  revalidatePath("/", "layout");
  redirect("/configuracoes?ok=1");
}
