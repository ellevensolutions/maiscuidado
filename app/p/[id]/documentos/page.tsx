import Link from "next/link";
import { requireMember } from "@/lib/access";
import { Empty, ErrorBox, Main, TopBar } from "@/components/ui";
import { DocumentItem } from "@/components/DocumentItem";
import { DocumentUpload } from "@/components/DocumentUpload";
import { CATEGORY_LABEL } from "@/lib/labels";
import { deleteDocument } from "../actions";
import type { DocumentCategory, DocumentRow } from "@/lib/types";

export default async function DocumentosPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cat?: string; q?: string; erro?: string }>;
}) {
  const { id } = await params;
  const { cat, q, erro } = await searchParams;
  const { supabase, user, full } = await requireMember(id);

  let query = supabase
    .from("documents")
    .select("*")
    .eq("patient_id", id)
    .order("document_date", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (cat && cat in CATEGORY_LABEL) query = query.eq("category", cat);
  if (q) query = query.ilike("title", `%${q.replace(/[%_]/g, "")}%`);
  const { data } = await query;
  const docs = (data ?? []) as (DocumentRow & { uploaded_by: string | null })[];

  const base = `/p/${id}/documentos`;
  const cats = Object.keys(CATEGORY_LABEL) as DocumentCategory[];

  return (
    <>
      <TopBar title="Documentos" back={`/p/${id}`} />
      <Main>
        <ErrorBox message={erro} />
        {full ? (
          <DocumentUpload patientId={id} userId={user.id} />
        ) : (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            Você vê os documentos das consultas que acompanha. Para anexar, abra a consulta na agenda.
          </p>
        )}

        <form className="flex gap-2">
          {cat && <input type="hidden" name="cat" value={cat} />}
          <input name="q" defaultValue={q} className="input" placeholder="Buscar por título..." />
          <button className="btn-secondary">Buscar</button>
        </form>

        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          <Link href={base} className={`chip whitespace-nowrap px-3 py-1.5 ${!cat ? "bg-brand-600 text-white" : ""}`}>
            Todos
          </Link>
          {cats.map((c) => (
            <Link key={c} href={`${base}?cat=${c}`} className={`chip whitespace-nowrap px-3 py-1.5 ${cat === c ? "bg-brand-600 text-white" : ""}`}>
              {CATEGORY_LABEL[c]}
            </Link>
          ))}
        </div>

        {docs.length === 0 ? (
          <Empty>Nenhum documento encontrado.</Empty>
        ) : (
          <ul className="space-y-2">
            {docs.map((d) => (
              <li key={d.id} className="space-y-1">
                <DocumentItem d={d} />
                <div className="flex justify-between px-2 text-xs text-stone-500">
                  {d.appointment_id ? (
                    <Link className="underline" href={`/p/${id}/agenda/${d.appointment_id}`}>
                      ver consulta
                    </Link>
                  ) : (
                    <span />
                  )}
                  {d.category === "receita" && full && (
                    <Link className="font-medium text-brand-700 underline" href={`/p/${id}/assistente?receita=${d.id}`}>
                      💊 cadastrar remédios
                    </Link>
                  )}
                  {(full || d.uploaded_by === user.id) && (
                    <form action={deleteDocument.bind(null, id, d.id, base)}>
                      <button className="hover:text-red-600">excluir</button>
                    </form>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Main>
    </>
  );
}
