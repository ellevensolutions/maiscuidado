import { requireUser } from "@/lib/access";
import { updateProfile } from "../actions";
import { Field, Main, Section, TopBar } from "@/components/ui";
import { PushToggle } from "@/components/PushToggle";

export default async function ConfigPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const { ok } = await searchParams;
  const { supabase, user } = await requireUser();
  const { data: profile } = await supabase.from("profiles").select("full_name, phone").eq("id", user.id).single();

  return (
    <>
      <TopBar title="Configurações" back="/" />
      <Main>
        <Section title="Notificações">
          <div className="card">
            <PushToggle />
            <p className="mt-3 text-xs text-stone-500">
              Você recebe aviso quando um compromisso é agendado ou remarcado, e lembretes na véspera e 2h antes. Ative em cada celular que quiser usar.
            </p>
          </div>
        </Section>

        <Section title="Seus dados">
          <form action={updateProfile} className="card space-y-3">
            {ok && <p className="rounded-xl bg-brand-50 p-2 text-sm text-brand-700">Dados salvos.</p>}
            <Field label="Seu nome (como a família te vê)">
              <input name="full_name" className="input" defaultValue={profile?.full_name ?? ""} />
            </Field>
            <Field label="Telefone">
              <input name="phone" type="tel" className="input" defaultValue={profile?.phone ?? ""} placeholder="(11) 9...." />
            </Field>
            <p className="text-sm text-stone-500">E-mail: {user.email}</p>
            <button className="btn-primary w-full">Salvar</button>
          </form>
        </Section>

        <form action="/auth/signout" method="post">
          <button className="btn-secondary w-full">Sair</button>
        </form>
      </Main>
    </>
  );
}
