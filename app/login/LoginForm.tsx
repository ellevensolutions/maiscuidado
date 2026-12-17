"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function LoginForm() {
  const supabase = createClient();
  const router = useRouter();
  const params = useSearchParams();
  const rawNext = params.get("next") || "/";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: {
        shouldCreateUser: true,
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    setLoading(false);
    if (error) setError(error.message);
    else setStep("code");
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: "email" });
    setLoading(false);
    if (error) setError("Código inválido ou expirado. Tente novamente.");
    else {
      router.replace(next);
      router.refresh();
    }
  }

  if (step === "code") {
    return (
      <form onSubmit={verify} className="card space-y-4">
        <p className="text-stone-700">
          Enviamos um código para <strong>{email}</strong>. Digite-o abaixo (ou toque no link do e-mail).
        </p>
        <input
          className="input text-center text-2xl tracking-[.4em]"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={10}
          placeholder="000000"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          required
          autoFocus
        />
        {error && <p className="text-sm text-red-700">{error}</p>}
        <button className="btn-primary w-full" disabled={loading || code.length < 6}>
          {loading ? "Verificando..." : "Entrar"}
        </button>
        <button type="button" className="w-full text-sm text-stone-500 underline" onClick={() => setStep("email")}>
          Usar outro e-mail
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={sendCode} className="card space-y-4">
      <label className="block">
        <span className="label">Seu e-mail</span>
        <input
          className="input"
          type="email"
          autoComplete="email"
          placeholder="voce@email.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </label>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button className="btn-primary w-full" disabled={loading}>
        {loading ? "Enviando..." : "Receber código de acesso"}
      </button>
      <p className="text-center text-xs text-stone-500">Sem senha: você recebe um código por e-mail a cada acesso.</p>
    </form>
  );
}
