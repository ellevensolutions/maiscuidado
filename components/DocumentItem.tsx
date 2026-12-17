import { CATEGORY_LABEL } from "@/lib/labels";
import { formatPlainDate, formatDate } from "@/lib/dates";
import type { DocumentRow } from "@/lib/types";

export function DocumentItem({ d }: { d: DocumentRow }) {
  const icon = d.mime_type?.startsWith("image/") ? "🖼️" : d.mime_type === "application/pdf" ? "📕" : "📄";
  return (
    <a href={`/api/documentos/${d.id}`} target="_blank" rel="noreferrer" className="card flex items-center gap-3 hover:border-brand-500">
      <span className="text-2xl">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{d.title}</div>
        <div className="text-sm text-stone-500">
          {CATEGORY_LABEL[d.category]} · {d.document_date ? formatPlainDate(d.document_date) : formatDate(d.created_at)}
        </div>
      </div>
      <span className="text-stone-400">↗</span>
    </a>
  );
}
