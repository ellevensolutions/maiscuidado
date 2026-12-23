import { requireMember } from "@/lib/access";
import { ErrorBox, Field, Main, Section, TopBar } from "@/components/ui";
import { ShareInvite } from "@/components/ShareInvite";
import { MEMBER_SELECT } from "@/lib/queries";
import { ROLE_HELP, ROLE_LABEL, personName } from "@/lib/labels";
import { formatDate } from "@/lib/dates";
import { appOrigin } from "@/lib/url";
import { changeMemberRole, createInvitation, removeMember, revokeInvitation, setMemberAlert, setNotifyPending, setSimpleMode, updateMember } from "../actions";
import { ALERT_OPTIONS, alertOn, type MemberAlerts } from "@/lib/alerts";
import type { Member, MemberRole } from "@/lib/types";

type Invite = { id: string; email: string; full_name: string | null; role: MemberRole; relationship: string | null; token: string; expires_at: string; accepted_at: string | null };

export default async function FamiliaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ convite?: string; erro?: string }>;
}) {
  const { id } = await params;
  const { convite, erro } = await searchParams;
  const { supabase, user, owner, role: myRole } = await requireMember(id);

  const [{ data: patient }, { data: members }, { data: invites }] = await Promise.all([
    supabase.from("patients").select("full_name").eq("id", id).single(),
    supabase.from("patient_members").select(`*, ${MEMBER_SELECT.replace(/^user_id, role, relationship, /, "")}`).eq("patient_id", id).order("created_at"),
    owner
      ? supabase.from("invitations").select("*").eq("patient_id", id).is("accepted_at", null).order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as Invite[] }),
  ]);
  const origin = await appOrigin();
  const patientName = patient?.full_name?.split(" ")[0] ?? "o paciente";
  const pending = (invites ?? []) as Invite[];
  const roles: Exclude<MemberRole, "owner">[] = ["family", "companion", "patient"];

  return (
    <>
      <TopBar title="Família e acompanhantes" back={`/p/${id}`} />
      <Main>
        <ErrorBox message={erro} />

        {(myRole === "owner" || myRole === "family") &&
          ((members ?? []) as unknown as (Member & MemberAlerts)[])
            .filter((m) => m.role === "patient")
            .map((m) => {
              const first = personName(m.profiles).split(" ")[0];
              return (
                <Section key={`alertas-${m.user_id}`} title={`Notificações de ${first}`}>
                  <div id={`alertas-${m.user_id}`} className="card space-y-1">
                    <p className="pb-2 text-sm text-stone-600">
                      Escolha o que chega no celular de {first}. Muitos avisos atrapalham: deixe só o que ajuda no dia a dia. Quem não recebe continua vendo tudo no app.
                    </p>
                    {ALERT_OPTIONS.map((o) => {
                      const on = alertOn(m, o.kind);
                      return (
                        <form key={o.kind} action={setMemberAlert.bind(null, id, m.user_id, o.kind, !on)} className="flex items-center gap-3 border-t border-stone-100 py-2 first:border-0">
                          <span className="text-2xl">{o.emoji}</span>
                          <span className="flex-1 text-sm">
                            <span className="block font-semibold">{o.label}</span>
                            <span className="block text-stone-500">{o.help}</span>
                          </span>
                          <button
                            aria-label={`${o.label}: ${on ? "ligado, toque para desligar" : "desligado, toque para ligar"}`}
                            className={`relative h-8 w-14 shrink-0 rounded-full transition ${on ? "bg-brand-600" : "bg-stone-300"}`}
                          >
                            <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? "left-7" : "left-1"}`} />
                          </button>
                        </form>
                      );
                    })}
                  </div>
                </Section>
              );
            })}

        <Section title="Quem tem acesso">
          <ul className="space-y-2">
            {((members ?? []) as unknown as Member[]).map((m) => (
              <li key={m.user_id} className="card space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      {personName(m.profiles)} {m.user_id === user.id && <span className="text-stone-400">(você)</span>}
                    </div>
                    <div className="text-sm text-stone-500">
                      {ROLE_LABEL[m.role]}
                      {m.relationship ? ` · ${m.relationship}` : ""}
                    </div>
                  </div>
                </div>
                {owner && (
                  <details className="group">
                    <summary className="cursor-pointer list-none text-sm font-medium text-brand-700">✏️ Editar dados</summary>
                    <form action={updateMember.bind(null, id, m.user_id)} className="mt-2 space-y-2">
                      <Field label="Nome">
                        <input name="full_name" className="input" required defaultValue={m.profiles?.full_name ?? ""} placeholder="Nome completo" />
                      </Field>
                      <Field label="Parentesco / função">
                        <input name="relationship" className="input" defaultValue={m.relationship ?? ""} placeholder="filha, cuidador..." />
                      </Field>
                      <Field label="Telefone">
                        <input name="phone" type="tel" className="input" defaultValue={m.profiles?.phone ?? ""} placeholder="(11) 9...." />
                      </Field>
                      <button className="btn-primary w-full py-2 text-sm">Salvar dados</button>
                    </form>
                    {(() => {
                      const pref = (m as Member & { simple_mode?: boolean | null }).simple_mode;
                      const on = pref ?? m.role === "patient";
                      return (
                        <form action={setSimpleMode.bind(null, id, m.user_id, !on)} className="mt-3 flex items-center gap-3 rounded-xl bg-stone-50 p-3">
                          <span className="flex-1 text-sm">
                            <span className="block font-semibold">{on ? "Modo simples ligado" : "Modo simples desligado"}</span>
                            <span className="block text-stone-500">Letras maiores e só o essencial: consulta, remédios do dia, contar como está e tirar dúvidas.</span>
                          </span>
                          <button className="btn-secondary px-3 py-2 text-sm">{on ? "Desligar" : "Ligar"}</button>
                        </form>
                      );
                    })()}
                    {m.role !== "companion" && m.role !== "patient" &&
                      (() => {
                        const pref = (m as Member & { notify_pending?: boolean | null }).notify_pending;
                        const on = pref !== false;
                        return (
                          <form action={setNotifyPending.bind(null, id, m.user_id, !on)} className="mt-3 flex items-center gap-3 rounded-xl bg-stone-50 p-3">
                            <span className="flex-1 text-sm">
                              <span className="block font-semibold">📋 Avisos de pendências {on ? "ligados" : "desligados"}</span>
                              <span className="block text-stone-500">
                                Remédio para comprar, exame ou especialista para agendar: aviso na hora e lembrete diário às 9h.
                              </span>
                            </span>
                            <button className="btn-secondary px-3 py-2 text-sm">{on ? "Desligar" : "Ligar"}</button>
                          </form>
                        );
                      })()}
                  </details>
                )}
                {owner && m.user_id !== user.id && (
                  <div className="flex gap-2">
                    <form action={changeMemberRole.bind(null, id, m.user_id)} className="flex flex-1 gap-2">
                      <select name="role" defaultValue={m.role} className="input py-2 text-sm">
                        {(["owner", ...roles] as MemberRole[]).map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABEL[r]}
                          </option>
                        ))}
                      </select>
                      <button className="btn-secondary px-3 py-2 text-sm">Salvar</button>
                    </form>
                    <form action={removeMember.bind(null, id, m.user_id)}>
                      <button className="btn-danger px-3 py-2 text-sm">Remover</button>
                    </form>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Section>

        {owner && (
          <>
            {convite && (
              <div className="card space-y-3 border-brand-500 bg-brand-50">
                <p className="font-semibold">Convite criado! Envie o link abaixo:</p>
                <code className="block break-all rounded-lg bg-white p-2 text-xs">{`${origin}/convite/${convite}`}</code>
                <ShareInvite url={`${origin}/convite/${convite}`} patientName={patientName} roleLabel={ROLE_LABEL[pending.find((i) => i.token === convite)?.role ?? "family"]} inviteeName={pending.find((i) => i.token === convite)?.full_name} />
                <p className="text-xs text-stone-600">A pessoa precisa entrar com o mesmo e-mail informado no convite.</p>
              </div>
            )}

            <Section title="Convidar pessoa">
              <form action={createInvitation.bind(null, id)} className="card space-y-3">
                <Field label="Nome">
                  <input name="full_name" className="input" required placeholder="Ex.: Cristina Adolfs" autoComplete="off" />
                </Field>
                <Field label="E-mail">
                  <input name="email" type="email" className="input" required placeholder="irma@email.com" />
                </Field>
                <Field label="Parentesco / função">
                  <input name="relationship" className="input" placeholder="irmã, cuidador, enfermeira..." />
                </Field>
                <fieldset className="space-y-2">
                  <legend className="label">Nível de acesso</legend>
                  {roles.map((r, i) => (
                    <label key={r} className="flex gap-3 rounded-xl border border-stone-200 p-3 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50">
                      <input type="radio" name="role" value={r} defaultChecked={i === 0} className="mt-1" />
                      <span>
                        <span className="block font-medium">{ROLE_LABEL[r]}</span>
                        <span className="block text-sm text-stone-500">{ROLE_HELP[r]}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
                <button className="btn-primary w-full">Gerar convite</button>
              </form>
            </Section>

            {pending.length > 0 && (
              <Section title="Convites pendentes">
                <ul className="space-y-2">
                  {pending.map((i) => {
                    const url = `${origin}/convite/${i.token}`;
                    const expired = new Date(i.expires_at) < new Date();
                    return (
                      <li key={i.id} className="card space-y-2">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="font-medium">{i.full_name || i.email}</div>
                            {i.full_name && <div className="text-sm text-stone-500">{i.email}</div>}
                            <div className="text-sm text-stone-500">
                              {ROLE_LABEL[i.role]} · {expired ? "expirado" : `válido até ${formatDate(i.expires_at)}`}
                            </div>
                          </div>
                          <form action={revokeInvitation.bind(null, id, i.id)}>
                            <button className="text-sm text-red-600">Cancelar</button>
                          </form>
                        </div>
                        {!expired && <ShareInvite url={url} patientName={patientName} roleLabel={ROLE_LABEL[i.role]} inviteeName={i.full_name} />}
                      </li>
                    );
                  })}
                </ul>
              </Section>
            )}
          </>
        )}

        {!owner && (
          <form action={removeMember.bind(null, id, user.id)} className="pt-4">
            <button className="btn-danger w-full">Sair deste prontuário</button>
          </form>
        )}
      </Main>
    </>
  );
}
