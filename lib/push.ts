import "server-only";
import * as webpush from "web-push";
import { createAdminClient } from "./supabase/admin";
import { alertOn, isPrefKind, type MemberAlerts } from "./alerts";

let configured = false;
function configure() {
  if (configured) return true;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@example.com", pub, priv);
  configured = true;
  return true;
}

export type PushPayload = { title: string; body: string; url?: string; tag?: string; /** Emergência: fica na tela até a pessoa tocar e vibra mais. */ urgent?: boolean };

/** De onde veio o aviso: com isto ele também fica guardado na central de notificações (sininho). */
export type NotifyMeta = { patientId: string; kind: NotificationKind };
export type NotificationKind = "compromisso" | "lembrete" | "acompanhante" | "remedio" | "relato" | "gravacao" | "emergencia" | "pendencia" | "aviso";

/** Tira quem desligou este tipo de aviso (ex.: a família desligou os lembretes do paciente). */
async function filterByPrefs(ids: string[], meta: NotifyMeta) {
  try {
    const { data, error } = await createAdminClient().from("patient_members").select("*").eq("patient_id", meta.patientId).in("user_id", ids);
    if (error || !data) return ids;
    const off = new Set((data as (MemberAlerts & { user_id: string })[]).filter((m) => !alertOn(m, meta.kind as "compromisso")).map((m) => m.user_id));
    return ids.filter((u) => !off.has(u));
  } catch {
    return ids;
  }
}

/** Guarda o aviso na central de cada pessoa (mesmo quem não tem push ligado). */
export async function recordNotifications(userIds: string[], payload: PushPayload, meta: NotifyMeta) {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return;
  try {
    const { error } = await createAdminClient()
      .from("notifications")
      .insert(ids.map((user_id) => ({ user_id, patient_id: meta.patientId, kind: meta.kind, title: payload.title.slice(0, 300), body: payload.body.slice(0, 2000), url: payload.url ?? null, tag: payload.tag ?? null })));
    if (error) console.error("recordNotifications", error.code, error.message);
  } catch (e) {
    console.error("recordNotifications", (e as Error).message);
  }
}

/**
 * Envia push para todos os dispositivos dos usuários informados. Remove inscrições expiradas.
 * Com `meta`, o aviso também vai para a central de notificações.
 */
export async function sendPushToUsers(userIds: string[], payload: PushPayload, meta?: NotifyMeta) {
  let ids = [...new Set(userIds)].filter(Boolean);
  if (meta && ids.length && isPrefKind(meta.kind)) ids = await filterByPrefs(ids, meta);
  if (meta) await recordNotifications(ids, payload, meta);
  if (!ids.length || !configure()) return { sent: 0 };

  const admin = createAdminClient();
  const { data: subs } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .in("user_id", ids);

  let sent = 0;
  const expired: string[] = [];
  await Promise.all(
    (subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: 60 * 60 * 12, urgency: "high" },
        );
        sent++;
      } catch (err: unknown) {
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) expired.push(s.id);
        else console.error("push error", code, (err as Error).message);
      }
    }),
  );
  if (expired.length) await admin.from("push_subscriptions").delete().in("id", expired);
  return { sent };
}
