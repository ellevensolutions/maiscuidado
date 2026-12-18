"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { CATEGORY_LABEL } from "@/lib/labels";
import type { DocumentCategory } from "@/lib/types";

const MAX_MB = 25;

function safeName(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .slice(-80);
}

export function DocumentUpload({
  patientId,
  appointmentId,
  userId,
  defaultCategory = "exame",
  canManageMeds = true,
}: {
  patientId: string;
  appointmentId?: string | null;
  userId: string;
  defaultCategory?: DocumentCategory;
  canManageMeds?: boolean;
}) {
  const supabase = createClient();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState("");
  const [receitaIds, setReceitaIds] = useState<string[]>([]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const files = Array.from(fileRef.current?.files ?? []);
    if (!files.length) return setError("Escolha ao menos um arquivo.");
    const tooBig = files.find((f) => f.size > MAX_MB * 1024 * 1024);
    if (tooBig) return setError(`"${tooBig.name}" passa de ${MAX_MB} MB.`);

    setBusy(true);
    setError(null);
    const title = String(fd.get("title") || "").trim();
    const category = String(fd.get("category")) as DocumentCategory;
    const document_date = String(fd.get("document_date") || "") || null;
    const notes = String(fd.get("notes") || "").trim() || null;
    const savedReceitas: string[] = [];

    for (const [i, file] of files.entries()) {
      setProgress(files.length > 1 ? `Enviando ${i + 1} de ${files.length}...` : "Enviando...");
      const path = `${patientId}/${appointmentId ?? "geral"}/${crypto.randomUUID()}-${safeName(file.name)}`;
      const up = await supabase.storage.from("documents").upload(path, file, {
        contentType: file.type || "application/octet-stream",
        upsert: false,
      });
      if (up.error) {
        setError(`Falha ao enviar "${file.name}": ${up.error.message}`);
        setBusy(false);
        return;
      }
      const { data: inserted, error: insErr } = await supabase.from("documents").insert({
        patient_id: patientId,
        appointment_id: appointmentId ?? null,
        category,
        title: files.length === 1 && title ? title : title ? `${title} (${i + 1})` : file.name,
        document_date,
        notes,
        storage_path: path,
        mime_type: file.type || null,
        size_bytes: file.size,
        uploaded_by: userId,
      }).select("id").single();
      if (inserted && category === "receita" && canManageMeds) savedReceitas.push(inserted.id);
      if (insErr) {
        await supabase.storage.from("documents").remove([path]);
        setError(insErr.message);
        setBusy(false);
        return;
      }
    }
    setBusy(false);
    setProgress("");
    setOpen(false);
    setReceitaIds(savedReceitas);
    form.reset();
    router.refresh();
  }

  if (!open && receitaIds.length) {
    return (
      <div className="card space-y-3 border-brand-500 bg-brand-50">
        <p className="font-semibold">📋 Receita guardada!</p>
        <p className="text-sm text-stone-700">Quer que o assistente leia a receita e cadastre os remédios com os alertas de horário?</p>
        <Link href={`/p/${patientId}/assistente?receita=${receitaIds.join(",")}`} className="btn-primary w-full">
          💊 Ler receita e cadastrar remédios
        </Link>
        <button type="button" className="w-full text-sm text-stone-500 underline" onClick={() => setReceitaIds([])}>
          Agora não
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary w-full" onClick={() => setOpen(true)}>
        📎 Anexar documento ou foto
      </button>
    );
  }

  return (
    <form onSubmit={onSubmit} className="card space-y-3">
      <label className="block">
        <span className="label">Arquivo(s) — PDF ou foto</span>
        <input ref={fileRef} type="file" accept="application/pdf,image/*" multiple className="input" required />
      </label>
      <label className="block">
        <span className="label">Título</span>
        <input name="title" className="input" placeholder="Ex.: Hemograma completo" />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Categoria</span>
          <select name="category" className="input" defaultValue={defaultCategory}>
            {(Object.keys(CATEGORY_LABEL) as DocumentCategory[]).map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Data do documento</span>
          <input name="document_date" type="date" className="input" />
        </label>
      </div>
      <label className="block">
        <span className="label">Observação</span>
        <input name="notes" className="input" placeholder="Opcional" />
      </label>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn-secondary flex-1" onClick={() => setOpen(false)} disabled={busy}>
          Cancelar
        </button>
        <button className="btn-primary flex-1" disabled={busy}>
          {busy ? progress : "Enviar"}
        </button>
      </div>
    </form>
  );
}
