import Link from "next/link";
import { requireMember } from "@/lib/access";
import { Main, Section, TopBar } from "@/components/ui";
import { EmergencyTrigger } from "@/components/EmergencyTrigger";
import { formatDateTime } from "@/lib/dates";
import { personName } from "@/lib/labels";
import type { ProfileLite } from "@/lib/types";
import { sendEmergency } from "../actions";

type Contact = { user_id: string; relationship: string | null; profiles: ProfileLite | null };
type AlertRow = { id: string; created_at: string; resolved_at: string | null; creator: ProfileLite | null };

export default async function EmergenciaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await requireMember(id);
  const [{ data: members }, { data: alerts }] = await Promise.all([
    supabase.from("patient_members").select("user_id, relationship, profiles(full_name, email, phone)").eq("patient_id", id),
    supabase
      .from("emergency_alerts")
      .select("id, created_at, resolved_at, creator:profiles!emergency_alerts_created_by_fkey(full_name, email)")
      .eq("patient_id", id)
      .order("created_at", { ascending: false })
      .limit(5),
  ]);
  const contacts = ((members ?? []) as unknown as Contact[]).filter((m) => m.user_id !== user.id && m.profiles?.phone);

  return (
    <>
      <TopBar title="Emergência" back={`/p/${id}`} />
      <Main>
        <EmergencyTrigger patientId={id} send={sendEmergency.bind(null, id)} />

        <a href="tel:192" className="card flex items-center gap-4 border-red-200">
          <span className="text-4xl">🚑</span>
          <span className="flex-1">
            <span className="block text-xl font-bold">Ligar 192 — SAMU</span>
            <span className="block text-sm text-stone-600">Dor no peito, falta de ar, desmaio, queda com batida na cabeça, fala enrolada.</span>
          </span>
        </a>

        {contacts.length > 0 && (
          <Section title="Ligar para a família">
            <div className="grid grid-cols-2 gap-3">
              {contacts.map((c) => (
                <a key={c.user_id} href={`tel:${c.profiles!.phone!.replace(/[^\d+]/g, "")}`} className="card flex flex-col items-center gap-1 py-4 text-center">
                  <span className="text-3xl">📞</span>
                  <span className="font-semibold">{personName(c.profiles)}</span>
                  {c.relationship && <span className="text-xs text-stone-500">{c.relationship}</span>}
                </a>
              ))}
            </div>
          </Section>
        )}

        {(alerts ?? []).length > 0 && (
          <Section title="Últimos alertas">
            <ul className="space-y-2">
              {((alerts ?? []) as unknown as AlertRow[]).map((a) => (
                <li key={a.id}>
                  <Link href={`/p/${id}/emergencia/${a.id}`} className="card flex items-center justify-between gap-2 text-sm">
                    <span>
                      {formatDateTime(a.created_at)} · {personName(a.creator)}
                    </span>
                    <span className={`chip ${a.resolved_at ? "" : "bg-red-50 text-red-700"}`}>{a.resolved_at ? "encerrado" : "aberto"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </Main>
    </>
  );
}
