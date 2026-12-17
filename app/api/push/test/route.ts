import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sendPushToUsers } from "@/lib/push";

export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const r = await sendPushToUsers([user.id], {
    title: "Mais Cuidados",
    body: "Notificações funcionando! Você receberá avisos de agendamentos e lembretes.",
    url: "/",
    tag: "teste",
  });
  return NextResponse.json(r, { status: r.sent ? 200 : 500 });
}
