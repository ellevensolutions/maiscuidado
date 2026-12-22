import { notFound } from "next/navigation";
import { requireMember } from "@/lib/access";
import { ErrorBox, Main, Section, TopBar } from "@/components/ui";
import { formatDateTime, formatTime } from "@/lib/dates";
import { personName } from "@/lib/labels";
import type { ProfileLite } from "@/lib/types";
import { acknowledgeEmergency, closeEmergency } from "../../actions";

type Alert = {
  id: string;
  created_at: string;
  created_by: string | null;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  resolved_at: string | null;
  creator: (ProfileLite & { phone?: string | null }) | null;
  resolver: ProfileLite | null;
};
type Ack = { user_id: string; created_at: string; profiles: ProfileLite | null };

export default async function AlertaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; alertId: string }>;
  searchParams: Promise<{ erro?: string; enviado?: string }>;
}) {
  const { id, alertId } = await params;
  const { erro, enviado } = await searchParams;
  const { supabase, user } = await requireMember(id);
  const [{ data }, { data: acks }] = await Promise.all([
    supabase
      .from("emergency_alerts")
      .select(
        "id, created_at, created_by, lat, lng, accuracy_m, resolved_at, creator:profiles!emergency_alerts_created_by_fkey(full_name, email, phone), resolver:profiles!emergency_alerts_resolved_by_fkey(full_name, email)",
      )
      .eq("id", alertId)
      .eq("patient_id", id)
      .maybeSingle(),
    supabase.from("emergency_acks").select("user_id, created_at, profiles(full_name, email)").eq("alert_id", alertId).order("created_at"),
  ]);
  if (!data) notFound();
  const a = data as unknown as Alert;
  const list = (acks ?? []) as unknown as Ack[];
  const mine = a.created_by === user.id;
  const acked = list.some((k) => k.user_id === user.id);
  const phone = a.creator?.phone?.replace(/[^\d+]/g, "");

  return (
    <>
      <TopBar title={a.resolved_at ? "Emergência encerrada" : "🆘 Emergência"} back={`/p/${id}`} />
      <Main>
        <ErrorBox message={erro} />
        {enviado && (
          <div className="card border-red-200 bg-red-50 text-lg font-semibold text-red-800">
            {enviado === "repetido"
              ? "O alerta já tinha sido enviado agora há pouco. A família já foi avisada."
              : `✓ Alerta enviado. ${Number(enviado) > 0 ? "A família está sendo avisada no celular." : "Ninguém tem os avisos ligados no celular — ligue para alguém."}`}
          </div>
        )}

        <div className={`card space-y-2 ${a.resolved_at ? "" : "border-red-300"}`}>
          <div className="text-xl font-bold">
            {mine ? "Você" : personName(a.creator)} pediu ajuda às {formatTime(a.created_at)}
          </div>
          <div className="text-sm text-stone-600">{formatDateTime(a.created_at)}</div>
          {a.lat != null && a.lng != null && (
            <a href={`https://maps.google.com/?q=${a.lat},${a.lng}`} target="_blank" rel="noreferrer" className="btn-secondary w-full py-3">
              📍 Ver no mapa{a.accuracy_m ? ` (±${a.accuracy_m} m)` : ""}
            </a>
          )}
          {!mine && phone && (
            <a href={`tel:${phone}`} className="btn-primary w-full py-3 text-lg">
              📞 Ligar para {personName(a.creator)}
            </a>
          )}
          <a href="tel:192" className="btn-secondary w-full py-3">🚑 Ligar 192 — SAMU</a>
        </div>

        <Section title="Quem está cuidando">
          {list.length ? (
            <ul className="space-y-1">
              {list.map((k) => (
                <li key={k.user_id} className="card py-3 text-sm">
                  ✅ <b>{k.user_id === user.id ? "Você" : personName(k.profiles)}</b> — às {formatTime(k.created_at)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-stone-500">Ninguém confirmou ainda.</p>
          )}
          {!a.resolved_at && !mine && !acked && (
            <form action={acknowledgeEmergency.bind(null, id, a.id)}>
              <button className="btn-primary w-full py-4 text-lg">Estou cuidando disso</button>
            </form>
          )}
        </Section>

        {a.resolved_at ? (
          <p className="text-center text-sm text-stone-500">
            Encerrada às {formatTime(a.resolved_at)}
            {a.resolver ? ` por ${personName(a.resolver)}` : ""}.
          </p>
        ) : (
          <form action={closeEmergency.bind(null, id, a.id)}>
            <button className="btn-secondary w-full py-3">🟢 Está tudo bem — encerrar</button>
          </form>
        )}
      </Main>
    </>
  );
}
