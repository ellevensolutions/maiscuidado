import Link from "next/link";
import { requireMember } from "@/lib/access";
import { Empty, Main, TopBar } from "@/components/ui";
import { MarkNotificationsRead } from "@/components/MarkNotificationsRead";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import { formatDateTime } from "@/lib/dates";
import { pendingLine, type PendingTask } from "@/lib/pending";
import { clearReadNotifications, markNotificationsRead } from "../actions";

type Notif = { id: string; kind: string; title: string; body: string | null; url: string | null; created_at: string; read_at: string | null };

const KIND_ICON: Record<string, string> = {
  compromisso: "📅",
  lembrete: "⏰",
  acompanhante: "👤",
  remedio: "💊",
  relato: "📓",
  gravacao: "🎙️",
  emergencia: "🆘",
  pendencia: "📋",
  aviso: "🔔",
};

function when(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return "agora";
  if (diff < 3600_000) return `há ${Math.floor(diff / 60_000)} min`;
  if (diff < 12 * 3600_000) return `há ${Math.floor(diff / 3600_000)} h`;
  return formatDateTime(iso);
}

/** Central de notificações: pendências em aberto no alto e, embaixo, tudo que chegou por push. */
export default async function NotificacoesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, full } = await requireMember(id);

  const [{ data: notifs }, pendQ] = await Promise.all([
    supabase.from("notifications").select("id, kind, title, body, url, created_at, read_at").eq("user_id", user.id).eq("patient_id", id).order("created_at", { ascending: false }).limit(80),
    full
      ? supabase.from("pending_tasks").select("id, kind, title, created_at, due_date").eq("patient_id", id).eq("status", "aberta").order("created_at")
      : Promise.resolve({ data: [] as Pick<PendingTask, "id" | "kind" | "title" | "created_at" | "due_date">[] }),
  ]);
  const list = (notifs ?? []) as Notif[];
  const pend = (pendQ.data ?? []) as Pick<PendingTask, "id" | "kind" | "title" | "created_at" | "due_date">[];
  const unreadIds = list.filter((n) => !n.read_at).map((n) => n.id);
  const hasRead = list.some((n) => n.read_at);

  return (
    <>
      <TopBar title="Notificações" back={`/p/${id}`} />
      <Main>
        {unreadIds.length > 0 && <MarkNotificationsRead action={markNotificationsRead.bind(null, id, unreadIds)} />}

        {full && (
          <Link href={`/p/${id}/pendencias`} className={`card block space-y-2 ${pend.length ? "border-amber-300 bg-amber-50" : ""}`}>
            <div className="flex items-center justify-between">
              <span className="text-lg font-bold">📋 Pendências {pend.length ? `(${pend.length})` : ""}</span>
              <span className="text-sm font-semibold text-brand-700">Ver todas ›</span>
            </div>
            {pend.length ? (
              <ul className="space-y-1 text-sm">
                {pend.slice(0, 5).map((t) => (
                  <li key={t.id}>{pendingLine(t)}</li>
                ))}
                {pend.length > 5 && <li className="text-stone-500">e mais {pend.length - 5}…</li>}
              </ul>
            ) : (
              <p className="text-sm text-stone-500">Nada pendente. 🎉</p>
            )}
          </Link>
        )}

        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-500">Avisos</h2>
          {list.length === 0 ? (
            <Empty>Nenhum aviso ainda. Tudo que chegar por notificação também aparece aqui.</Empty>
          ) : (
            <ul className="space-y-2">
              {list.map((n) => {
                const inner = (
                  <div className="flex gap-3">
                    <span className="text-2xl leading-none">{KIND_ICON[n.kind] ?? "🔔"}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start gap-2">
                        <p className={`flex-1 ${n.read_at ? "font-medium" : "font-bold"}`}>{n.title}</p>
                        {!n.read_at && <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-brand-600" aria-label="não lida" />}
                      </div>
                      {n.body && <p className="line-clamp-4 whitespace-pre-line text-sm text-stone-600">{n.body}</p>}
                      <p className="mt-1 text-xs text-stone-400">{when(n.created_at)}</p>
                    </div>
                  </div>
                );
                const cls = `card block ${n.read_at ? "" : "border-brand-200 bg-brand-50/60"}`;
                return (
                  <li key={n.id}>
                    {n.url?.startsWith("/") ? (
                      <Link href={n.url} className={cls}>
                        {inner}
                      </Link>
                    ) : (
                      <div className={cls}>{inner}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {hasRead && (
            <div className="pt-2">
              <ConfirmDelete action={clearReadNotifications.bind(null, id)} label="Limpar avisos já lidos" confirmLabel="Confirmar: apagar os lidos" />
            </div>
          )}
        </section>
      </Main>
    </>
  );
}
