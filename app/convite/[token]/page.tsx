import { redirect } from "next/navigation";
import { requireUser } from "@/lib/access";
import { ErrorBox, Main, TopBar } from "@/components/ui";
import { ROLE_HELP, ROLE_LABEL } from "@/lib/labels";
import type { MemberRole } from "@/lib/types";

async function accept(token: string) {
  "use server";
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("accept_invitation", { p_token: token });
  if (error) redirect(`/convite/${token}?erro=${encodeURIComponent(error.message)}`);
  redirect(`/p/${data}`);
}

export default async function ConvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ erro?: string }> }) {
  const { token } = await params;
  const { erro } = await searchParams;
  const { supabase, user } = await requireUser();
  const { data } = await supabase.rpc("get_invitation", { p_token: token });
  const inv = (data as { patient_name: string; role: MemberRole; email: string; expired: boolean; accepted: boolean }[] | null)?.[0];

  return (
    <>
      <TopBar title="Convite" back="/" />
      <Main>
        {!inv ? (
          <ErrorBox message="Convite não encontrado." />
        ) : (
          <div className="card space-y-4">
            <p className="text-lg">
              Você foi convidado(a) para acompanhar <strong>{inv.patient_name}</strong> como <strong>{ROLE_LABEL[inv.role]}</strong>.
            </p>
            {inv.role !== "owner" && <p className="text-sm text-stone-600">{ROLE_HELP[inv.role]}</p>}
            <ErrorBox message={erro} />
            {inv.accepted ? (
              <ErrorBox message="Este convite já foi utilizado." />
            ) : inv.expired ? (
              <ErrorBox message="Este convite expirou. Peça um novo ao administrador." />
            ) : inv.email.toLowerCase() !== (user.email ?? "").toLowerCase() ? (
              <ErrorBox message={`Este convite é para ${inv.email}. Você entrou como ${user.email}. Saia e entre com o e-mail do convite.`} />
            ) : (
              <form action={accept.bind(null, token)}>
                <button className="btn-primary w-full">Aceitar convite</button>
              </form>
            )}
          </div>
        )}
      </Main>
    </>
  );
}
