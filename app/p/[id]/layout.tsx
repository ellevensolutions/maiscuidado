import { requireMember } from "@/lib/access";
import { VoiceBar } from "@/components/VoiceBar";

/**
 * Casca do app: o conteúdo rola dentro desta área e, embaixo, a barra de acesso
 * rápido (Início + falar com o assistente) fica fixa em todas as telas.
 */
export default async function PatientLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { simple } = await requireMember(id);
  return (
    <div className={`flex h-dvh flex-col overflow-hidden ${simple ? "simple-mode" : ""}`}>
      <div id="app-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
        {children}
      </div>
      <VoiceBar patientId={id} simple={simple} />
    </div>
  );
}
