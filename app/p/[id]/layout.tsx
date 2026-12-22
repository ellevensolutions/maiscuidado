import { requireMember } from "@/lib/access";

/**
 * Casca do app: o conteúdo rola dentro desta área (sem barra de menu embaixo;
 * a navegação é pelos botões grandes do Início e pelo "‹" de cada tela).
 */
export default async function PatientLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { simple } = await requireMember(id);
  return (
    <div className={`flex h-dvh flex-col overflow-hidden ${simple ? "simple-mode" : ""}`}>
      <div id="app-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        {children}
      </div>
    </div>
  );
}
