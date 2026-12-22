import Link from "next/link";
import { requireMember } from "@/lib/access";
import { Empty, ErrorBox, Main, Section, TopBar } from "@/components/ui";
import { ContactActions } from "@/components/ContactActions";
import { CONTACT_KINDS, findContact, kindInfo, type CareContact } from "@/lib/contacts";

/** Médicos, clínicas, laboratórios… com ligar, WhatsApp e mapa a um toque. */
export default async function ContatosPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erro?: string; q?: string }>;
}) {
  const { id } = await params;
  const { erro, q } = await searchParams;
  const { supabase, full, simple } = await requireMember(id);

  const [{ data, error }, { data: appts }, { data: meds }] = await Promise.all([
    supabase.from("care_contacts").select("*").eq("patient_id", id).order("name"),
    full && !simple
      ? supabase.from("appointments").select("title, specialty, professional, location").eq("patient_id", id).order("starts_at", { ascending: false }).limit(40)
      : Promise.resolve({ data: [] as { title: string; specialty: string | null; professional: string | null; location: string | null }[] }),
    full && !simple
      ? supabase.from("medications").select("prescriber").eq("patient_id", id).not("prescriber", "is", null)
      : Promise.resolve({ data: [] as { prescriber: string | null }[] }),
  ]);
  const all = (data ?? []) as CareContact[];
  const term = q?.trim().toLowerCase();
  const contacts = term
    ? all.filter((c) => [c.name, c.specialty, c.notes, c.address].some((v) => v?.toLowerCase().includes(term)))
    : all;

  // Sugestões: médicos e locais que aparecem na agenda e nas receitas e ainda não estão nos contatos
  const seen = new Set<string>();
  const suggestions: { name: string; specialty?: string | null; address?: string | null; kind: string }[] = [];
  const push = (name: string | null | undefined, extra: { specialty?: string | null; address?: string | null; kind: string }) => {
    const n = name?.trim();
    if (!n || n.length < 4 || seen.has(n.toLowerCase()) || findContact(all, n)) return;
    seen.add(n.toLowerCase());
    suggestions.push({ name: n, ...extra });
  };
  for (const a of appts ?? []) {
    const doctor = a.professional || (/^(dr|dra|doutor|doutora)\b/i.test(a.title) ? a.title : null);
    push(doctor, { specialty: a.specialty, address: a.location, kind: "medico" });
  }
  for (const m of meds ?? []) push(m.prescriber, { kind: "medico" });

  const groups = CONTACT_KINDS.map((k) => ({ ...k, items: contacts.filter((c) => c.kind === k.value) })).filter((g) => g.items.length);

  return (
    <>
      <TopBar
        title="Contatos"
        back={`/p/${id}`}
        right={
          full && (
            <Link href={`/p/${id}/contatos/novo`} className="btn-primary px-3 py-2 text-sm">
              + Contato
            </Link>
          )
        }
      />
      <Main>
        <ErrorBox message={erro || (error?.message.includes("care_contacts") ? "Rode a migração 0010_contatos.sql no Supabase." : undefined)} />

        {all.length > 6 && (
          <form className="flex gap-2">
            <input name="q" defaultValue={q ?? ""} className="input" placeholder="Buscar: nome, especialidade…" />
            <button className="btn-secondary px-4">Buscar</button>
          </form>
        )}

        {groups.length ? (
          groups.map((g) => (
            <Section key={g.value} title={`${g.emoji} ${g.plural}`}>
              <ul className="space-y-3">
                {g.items.map((c) => (
                  <li key={c.id} id={`c-${c.id}`} className="card space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-lg font-bold leading-tight">{c.name}</div>
                        {c.specialty && <div className="text-stone-600">{c.specialty}</div>}
                        {c.phone && <div className="text-sm text-stone-500">📞 {c.phone}</div>}
                        {c.address && <div className="text-sm text-stone-500">📍 {c.address}</div>}
                        {c.notes && <div className="mt-1 whitespace-pre-line text-sm text-stone-500">{c.notes}</div>}
                      </div>
                      {full && (
                        <Link href={`/p/${id}/contatos/${c.id}`} className="text-sm font-medium text-brand-700">
                          Editar
                        </Link>
                      )}
                    </div>
                    <ContactActions c={c} />
                  </li>
                ))}
              </ul>
            </Section>
          ))
        ) : (
          <Empty>{term ? "Nenhum contato encontrado." : full ? "Nenhum contato ainda. Toque em + Contato para cadastrar médicos, clínicas e laboratórios." : "Nenhum contato cadastrado ainda."}</Empty>
        )}

        {suggestions.length > 0 && (
          <Section title="Da agenda e das receitas">
            <p className="text-sm text-stone-500">Toque para cadastrar e completar com telefone e endereço.</p>
            <div className="flex flex-wrap gap-2">
              {suggestions.slice(0, 10).map((s) => (
                <Link
                  key={s.name}
                  href={`/p/${id}/contatos/novo?${new URLSearchParams({ nome: s.name, tipo: s.kind, ...(s.specialty ? { especialidade: s.specialty } : {}), ...(s.address ? { endereco: s.address } : {}) })}`}
                  className="chip py-1.5 text-sm"
                >
                  {kindInfo(s.kind).emoji} {s.name} +
                </Link>
              ))}
            </div>
          </Section>
        )}
      </Main>
    </>
  );
}
