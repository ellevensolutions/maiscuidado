"use client";
import { useEffect, useState } from "react";

type State = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

export function PushToggle() {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!supported) return setState(isIOS() && !isStandalone() ? "ios-install" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })();
  }, []);

  async function enable() {
    setBusy(true);
    setMsg(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setState(perm === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!),
      });
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });
      if (!res.ok) throw new Error("Falha ao registrar o dispositivo");
      setState("on");
      setMsg("Pronto! Este dispositivo vai receber os avisos.");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await fetch("/api/push/subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
      await sub.unsubscribe();
    }
    setState("off");
    setBusy(false);
  }

  async function test() {
    setBusy(true);
    const res = await fetch("/api/push/test", { method: "POST" });
    setMsg(res.ok ? "Notificação de teste enviada." : "Não foi possível enviar o teste.");
    setBusy(false);
  }

  if (state === "loading") return <p className="text-stone-500">Verificando...</p>;

  if (state === "ios-install")
    return (
      <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        <p className="font-semibold">No iPhone, instale o app primeiro:</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Abra este site no <strong>Safari</strong>.</li>
          <li>Toque em <strong>Compartilhar</strong> (quadrado com seta ↑).</li>
          <li>Escolha <strong>Adicionar à Tela de Início</strong>.</li>
          <li>Abra o Mais Cuidados pelo ícone e volte a esta tela.</li>
        </ol>
        <p>Requer iOS 16.4 ou mais recente.</p>
      </div>
    );

  if (state === "unsupported") return <p className="text-sm text-stone-600">Este navegador não suporta notificações. Use Chrome (Android) ou Safari com o app instalado (iPhone).</p>;

  if (state === "denied")
    return <p className="text-sm text-stone-600">As notificações foram bloqueadas. Libere nas configurações do navegador/celular para este site e recarregue a página.</p>;

  return (
    <div className="space-y-2">
      {state === "on" ? (
        <>
          <p className="text-brand-700">✅ Notificações ativas neste dispositivo.</p>
          <div className="flex gap-2">
            <button className="btn-secondary flex-1" onClick={test} disabled={busy}>
              Enviar teste
            </button>
            <button className="btn-danger flex-1" onClick={disable} disabled={busy}>
              Desativar
            </button>
          </div>
        </>
      ) : (
        <button className="btn-primary w-full" onClick={enable} disabled={busy}>
          🔔 Ativar notificações neste celular
        </button>
      )}
      {msg && <p className="text-sm text-stone-600">{msg}</p>}
    </div>
  );
}
