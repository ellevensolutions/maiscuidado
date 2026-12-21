import { requireMember } from "@/lib/access";
import { PatientNav } from "@/components/PatientNav";

/**
 * Casca do app: o conteúdo rola dentro da área de cima e o menu fica parado embaixo.
 * (Com o menu em position: fixed, o Safari do iPhone às vezes o "solta" e ele sobe
 * junto com a página, principalmente depois de usar o teclado.)
 */
export default async function PatientLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { simple } = await requireMember(id);
  return (
    <div className={`flex h-dvh flex-col overflow-hidden ${simple ? "simple-mode" : ""}`}>
      {simple && <style>{"html{font-size:118.75%}body{font-size:20px}"}</style>}
      <div id="app-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
        {children}
      </div>
      <PatientNav patientId={id} simple={simple} />
    </div>
  );
}
