import { requireAdmin } from "@/lib/auth/permissions";
import { ParticipantTabs } from "@/components/admin/ParticipantTabs";
import "./participants.css";

export default async function ParticipantsLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin("participants.manage");
  return (
    <>
      <div className="adm-ph"><div><h1>Participants</h1><p className="amuted">Shortlisted teams and the people in them, imported from the Unstop export.</p></div></div>
      <ParticipantTabs />
      {children}
    </>
  );
}
