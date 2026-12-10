"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/ui/Spinner";
import { updateParticipantDetails, type ParticipantDetailsInput } from "./actions";

type Member = { id: string; full_name: string; email: string; phone: string; college: string | null; usn: string | null; is_leader: boolean };

export function ParticipantDetailsForm({ members }: { members: Member[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const original = () => members.map((member) => ({ ...member, usn: member.usn ?? "", college: member.college ?? "" }));
  const [rows, setRows] = useState(original);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function change(id: string, field: "phone" | "college" | "usn", value: string) { setRows((current) => current.map((row) => row.id === id ? { ...row, [field]: value } : row)); }
  function cancel() { setRows(original()); setFieldErrors({}); setError(null); setEditing(false); }
  async function save() {
    setBusy(true); setError(null); setFieldErrors({});
    const result = await updateParticipantDetails(rows as ParticipantDetailsInput[]);
    setBusy(false);
    if (!result.ok) { setError(result.error ?? "Please correct the highlighted details."); setFieldErrors(result.fieldErrors ?? {}); return; }
    setEditing(false); router.refresh();
  }

  return <section className="pr-card">
    <div className="pr-section-head"><div><h2>Team details</h2><p className="pr-muted">Review the contact details for every member.</p></div>{!editing && <button type="button" className="btn btn-line btn-sm" onClick={() => setEditing(true)}><span>Edit details</span></button>}</div>
    <div className="pr-members">{rows.map((member) => <article className="pr-member" key={member.id}>
      <div><b>{member.full_name}</b>{member.is_leader && <span className="pr-tag">Leader</span>}<small>{member.email}</small></div>
      {editing ? <div className="pr-member-fields">
        <label>Mobile number<input value={member.phone} onChange={(event) => change(member.id, "phone", event.target.value)} inputMode="numeric" autoComplete="tel" maxLength={16} />{fieldErrors[`${member.id}.phone`] && <small className="pr-err">{fieldErrors[`${member.id}.phone`]}</small>}</label>
        <label>USN / Student ID<input value={member.usn} onChange={(event) => change(member.id, "usn", event.target.value)} autoComplete="off" maxLength={30} placeholder="e.g. 1BY22EC001" />{fieldErrors[`${member.id}.usn`] && <small className="pr-err">{fieldErrors[`${member.id}.usn`]}</small>}</label>
        <label>Institution <small>Optional</small><input value={member.college} onChange={(event) => change(member.id, "college", event.target.value)} autoComplete="organization" maxLength={150} />{fieldErrors[`${member.id}.college`] && <small className="pr-err">{fieldErrors[`${member.id}.college`]}</small>}</label>
      </div> : <small>{member.phone} · {member.usn ? `USN/ID: ${member.usn}` : "USN/ID not added"}{member.college ? ` · ${member.college}` : ""}</small>}
    </article>)}</div>
    {error && <p className="pr-fail" role="alert">{error}</p>}
    {editing && <div className="pr-nav"><button type="button" className="btn btn-line" onClick={cancel} disabled={busy}><span>Cancel</span></button><button type="button" className="btn btn-go" onClick={save} disabled={busy} aria-busy={busy}><span>{busy && <Spinner />}{busy ? "Saving…" : "Save details"}</span></button></div>}
  </section>;
}
