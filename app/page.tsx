import Link from "next/link";
import { requireUser } from "@/lib/access";
import { createPatient } from "./actions";
import { ErrorBox, Field, Main, TopBar } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/labels";
import { ageFrom } from "@/lib/dates";
import type { MemberRole } from "@/lib/types";

type Row = { role: MemberRole; patients: { id: string; full_name: string; birth_date: string | null } | null };

export default async function Home({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string }> }) {
  const { erro, ok } = await searchParams;
  const { supabase, user } = await requireUser();
  const { data } = await supabase
    .from("patient_members")
    .select("role, patients(id, full_name, birth_date)")
    .eq("user_id", user.id)
    .order("created_at");
  const rows = ((data ?? []) as unknown as Row[]).filter((r) => r.patients);

  return (
    <>
      <TopBar
        title="Mais Cuidados"
        right={
          <Link href="/configuracoes" className="rounded-lg px-2 py-1 text-xl hover:bg-stone-100" aria-label="Configurações">
            ⚙️
          </Link>
        }
      />
      <Main>
        <h2 className="text-xl font-bold">Quem você acompanha</h2>
        {ok && <p className="rounded-xl bg-green-50 p-3 text-sm text-green-800">✅ {ok}</p>}
        {rows.length > 0 ? (
          <ul className="space-y-3">
            {rows.map(({ role, patients: p }) => {
              const age = ageFrom(p!.birth_date);
              return (
                <li key={p!.id}>
                  <Link href={`/p/${p!.id}`} className="card flex items-center gap-4 hover:border-brand-500">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-lg font-bold text-brand-700">
                      {p!.full_name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="flex-1">
                      <div className="font-semibold">{p!.full_name}</div>
                      <div className="text-sm text-stone-500">
                        {age !== null ? `${age} anos · ` : ""}
                        {ROLE_LABEL[role]}
                      </div>
                    </div>
                    <span className="text-stone-400">›</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-stone-600">
            Crie o prontuário de quem você cuida ou abra o link de convite que um familiar te enviou.
          </p>
        )}

        <details className="card" open={rows.length === 0}>
          <summary className="cursor-pointer font-semibold">+ Novo prontuário</summary>
          <form action={createPatient} className="mt-4 space-y-4">
            <ErrorBox message={erro} />
            <Field label="Nome completo de quem será acompanhado">
              <input name="full_name" className="input" required placeholder="Ex.: Margarete Silva" />
            </Field>
            <Field label="Data de nascimento">
              <input name="birth_date" type="date" className="input" />
            </Field>
            <Field label="Seu parentesco" hint="Ex.: filho, filha, neto, cuidador">
              <input name="relationship" className="input" placeholder="filho" />
            </Field>
            <button className="btn-primary w-full">Criar prontuário</button>
          </form>
        </details>
      </Main>
    </>
  );
}
