import { requireMember } from "@/lib/access";
import { PatientNav } from "@/components/PatientNav";

export default async function PatientLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireMember(id);
  return (
    <>
      {children}
      <PatientNav patientId={id} />
    </>
  );
}
