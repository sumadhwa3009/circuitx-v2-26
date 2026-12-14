"use client";
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { QRCodeSVG } from "qrcode.react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Spinner } from "@/components/ui/Spinner";
import { THEME_NAMES, type Theme } from "@/lib/participants/import";
import { precheckPayment, submitPayment } from "./actions";

export type FeeFormProps = {
  team: { id: string; name: string; theme: Theme; regn: string };
  members: { id: string; full_name: string; is_leader: boolean; email: string; usn: string | null }[];
  detailsComplete: boolean;
  amounts: { standard: number; concession: number };
  due: number | null;                       // balance owed after a rejected concession; skips the concession question
  payment: { qrImage: string | null; upiId: string | null; payeeName: string | null };
  deadline: string | null;
  note: string | null;                      // why a previous payment was rejected
};

const rs = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Shrinks a phone screenshot/photo to a JPEG under about 1 MB before upload. */
async function toJpeg(file: File, max = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", 0.82));
}

export function FeeForm({ team, members, detailsComplete, amounts, due, payment, deadline, note }: FeeFormProps) {
  const router = useRouter();
  const ready = !!payment.upiId; // the QR is generated from the UPI ID unless an image is provided
  const steps = due ? ["Team", "Payment", "Review"] : ["Team", "Category", "Payment", "Review"];
  const [step, setStep] = useState(0);
  const [claim, setClaim] = useState<"" | "no" | "yes">(due ? "no" : "");
  const [ieeeId, setIeeeId] = useState("");
  const [who, setWho] = useState("");
  const [txn, setTxn] = useState("");
  const [receipt, setReceipt] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [declared, setDeclared] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [fail, setFail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const concession = claim === "yes";
  const amount = due ?? (concession ? amounts.concession : amounts.standard);
  const name = steps[step];
  const holder = members.find((m) => m.id === who);

  function check(which: string): Record<string, string> {
    const e: Record<string, string> = {};
    if (which === "Team" && !detailsComplete) e.team = "Add the USN / Student ID of every member in the Team details section above and save, then continue.";
    if (which === "Category") {
      if (!claim) e.claim = "Choose Yes or No";
      if (claim === "yes") {
        if (!/^\d{6,10}$/.test(ieeeId.replace(/\s+/g, ""))) e.ieeeId = "Enter the IEEE membership number (digits only, usually 8)";
        if (!who) e.who = "Choose whose membership this is";
      }
    }
    if (which === "Payment") {
      if (!/^[A-Za-z0-9][A-Za-z0-9\-_/]{5,39}$/.test(txn.trim())) e.txn = "Enter the transaction ID / UTR (6 to 40 letters or digits)";
      if (!receipt) e.receipt = "Upload a screenshot or photo of your payment receipt";
    }
    if (which === "Review" && !declared) e.declared = "Please accept the declaration";
    return e;
  }

  function next() {
    const e = check(name);
    setErrs(e);
    if (Object.keys(e).length === 0) setStep((s) => Math.min(s + 1, steps.length - 1));
  }

  async function onReceipt(ev: React.ChangeEvent<HTMLInputElement>) {
    const f = ev.target.files?.[0];
    ev.target.value = "";
    if (!f) return;
    setErrs((p) => ({ ...p, receipt: "" }));
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { setErrs((p) => ({ ...p, receipt: "Use a JPG, PNG or WebP image (a screenshot works)" })); return; }
    if (f.size > 15 * 1024 * 1024) { setErrs((p) => ({ ...p, receipt: "That file is too large (max 15 MB)" })); return; }
    try {
      const blob = await toJpeg(f);
      setReceipt(blob);
      setPreview(URL.createObjectURL(blob));
    } catch {
      setErrs((p) => ({ ...p, receipt: "Could not read that image. Take a screenshot of the receipt instead." }));
    }
  }

  async function copyUpi() {
    if (!payment.upiId) return;
    try { await navigator.clipboard.writeText(payment.upiId); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* ignore */ }
  }

  async function submit() {
    const e = check("Review");
    setErrs(e);
    if (Object.keys(e).length || !receipt || busy) return;
    setBusy(true); setFail(null);
    try {
      const path = `${team.id}/${Date.now()}-receipt.jpg`;
      const { error: up } = await createClient().storage.from("payment-receipts").upload(path, receipt, { contentType: "image/jpeg" });
      const pre = await precheckPayment({ txnId: txn.trim() });
      if (!pre.ok) { setErrs(pre.fieldErrors ?? {}); if (pre.error) setFail(pre.error); if (pre.fieldErrors?.txnId) setStep(steps.indexOf("Payment")); return; }
      if (up) throw new Error("Receipt upload failed. Please try again.");
      const res = await submitPayment({
        concession, ieeeMemberId: concession ? ieeeId : undefined, ieeeParticipantId: concession ? who : undefined,
        txnId: txn.trim(), receiptPath: path, declared,
      });
      if (res.ok) router.refresh();
      else { setErrs(res.fieldErrors ?? {}); if (res.error) setFail(res.error); if (res.fieldErrors?.txnId) setStep(steps.indexOf("Payment")); }
    } catch (err) {
      setFail(err instanceof Error ? err.message : "Something went wrong. Nothing was submitted. Please try again.");
    } finally { setBusy(false); }
  }

  const E = ({ k }: { k: string }) => (errs[k] ? <span className="pr-err" role="alert">{errs[k]}</span> : null);
  const remark = `CircuitX26 ${team.regn}`.slice(0, 40);
  const upiHref = payment.upiId
    ? `upi://pay?pa=${encodeURIComponent(payment.upiId)}${payment.payeeName ? `&pn=${encodeURIComponent(payment.payeeName)}` : ""}&am=${amount}&cu=INR&tn=${encodeURIComponent(remark)}`
    : null;

  return (
    <div className="pr-fee">
      <ol className="pr-steps" aria-label="Progress">
        {steps.map((s, i) => <li key={s} className={i === step ? "on" : i < step ? "done" : ""} aria-current={i === step ? "step" : undefined}><span>{i + 1}</span>{s}</li>)}
      </ol>

      {note && <p className="pr-warn" role="status"><b>{due ? "Your payment was short." : "Your previous payment was not accepted."}</b> {note}</p>}
      {due && <p className="pr-warn" role="status">A balance of <b>{rs(due)}</b> is due for your team. You do not need to pay the full fee again.</p>}

      {name === "Team" && (
        <section className="pr-pane">
          <h3>Check your team details</h3>
          <p className="pr-muted">These come from your registration. If anything is wrong, contact the organisers before paying.</p>
          <dl className="pr-dl">
            <div><dt>Team</dt><dd>{team.name}</dd></div>
            <div><dt>Registration ID</dt><dd>{team.regn}</dd></div>
            <div><dt>Theme</dt><dd>{team.theme} · {THEME_NAMES[team.theme]}</dd></div>
          </dl>
          <ul className="pr-members">
            {members.map((m) => <li key={m.id}><b>{m.full_name}</b>{m.is_leader && <span className="pr-tag">Leader</span>}<small>{m.email}{m.usn ? ` · ${m.usn}` : " · USN missing"}</small></li>)}
          </ul>
          <E k="team" />
          {deadline && <p className="pr-muted">Pay by <b>{deadline}</b> to confirm your place.</p>}
        </section>
      )}

      {name === "Category" && (
        <section className="pr-pane">
          <h3>Are you claiming the IEEE concession?</h3>
          <p className="pr-muted">The concession applies only if at least one team member holds an <b>IEEE Power &amp; Energy Society (PES)</b> or <b>IEEE Circuits and Systems Society (CAS)</b> membership. A general IEEE membership alone does not qualify.</p>
          <div className="pr-choices" role="radiogroup" aria-label="IEEE concession">
            <label className={claim === "no" ? "on" : ""}><input type="radio" name="claim" checked={claim === "no"} onChange={() => setClaim("no")} /><span><b>No</b><small>{rs(amounts.standard)} per team</small></span></label>
            <label className={claim === "yes" ? "on" : ""}><input type="radio" name="claim" checked={claim === "yes"} onChange={() => setClaim("yes")} /><span><b>Yes</b><small>{rs(amounts.concession)} per team</small></span></label>
          </div>
          <E k="claim" />
          {claim === "yes" && (
            <div className="pr-fields">
              <label>IEEE membership ID <small>The member number, digits only</small>
                <input value={ieeeId} onChange={(e) => setIeeeId(e.target.value)} inputMode="numeric" autoComplete="off" placeholder="12345678" /><E k="ieeeId" />
              </label>
              <label>Whose membership is this?
                <select value={who} onChange={(e) => setWho(e.target.value)}>
                  <option value="">Choose a team member</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.full_name}{m.is_leader ? " (leader)" : ""}</option>)}
                </select><E k="who" />
              </label>
              <p className="pr-muted">The organisers will check this ID against the member&apos;s PES or CAS membership before approving the concession.</p>
            </div>
          )}
        </section>
      )}

      {name === "Payment" && (
        <section className="pr-pane">
          <h3>Pay {rs(amount)}</h3>
          <ol className="pr-how">
            <li>Open any UPI app (Google Pay, PhonePe, Paytm, BHIM or your bank&apos;s app).</li>
            <li>Scan the QR below, or on a phone tap <b>Open my UPI app</b>, or pay to the UPI ID shown.</li>
            <li>Pay exactly <b>{rs(amount)}</b> as a <b>single payment</b> for your whole team. Do not pay twice.</li>
            <li>If the app lets you add a note, write <b>{remark}</b> so we can match the payment to your team.</li>
            <li>When it succeeds, copy the <b>UPI transaction ID (UTR)</b> and take a <b>screenshot</b> of the success screen.</li>
            <li>Enter the transaction ID and upload the screenshot below.</li>
            <li>The screenshot should contain the UTR ID and payment date.</li>
          </ol>
          <div className="pr-pay">
            <div className="pr-qr">
              {payment.qrImage ? (
                <Image src={payment.qrImage} alt={`UPI QR code to pay ${rs(amount)}`} width={260} height={260} unoptimized />
              ) : upiHref ? (
                <QRCodeSVG value={upiHref} size={240} level="M" role="img" aria-label={`UPI QR code to pay ${rs(amount)}`} />
              ) : (
                <div className="pr-qr-ph">The QR code will appear here</div>
              )}
            </div>
            <div className="pr-paytext">
              <p className="pr-amt">{rs(amount)}</p>
              <dl className="pr-dl tight">
                {payment.payeeName && <div><dt>Payee</dt><dd>{payment.payeeName}</dd></div>}
                <div><dt>UPI ID</dt><dd>{payment.upiId ? <>{payment.upiId} <button type="button" className="pr-copy" onClick={copyUpi}>{copied ? "Copied" : "Copy"}</button></> : "To be announced"}</dd></div>
                <div><dt>Amount</dt><dd>{rs(amount)}</dd></div>
              </dl>
              {upiHref && <a className="btn btn-line btn-sm pr-upi" href={upiHref}><span>Open my UPI app</span></a>}
              <p className="pr-muted">The QR already contains the amount. If your app asks for it, enter {rs(amount)}.</p>
            </div>
          </div>
          {!ready && <p className="pr-warn" role="status">The payment details have not been published yet, so you cannot submit. Please check back soon.</p>}
          <div className="pr-fields">
            <label>Transaction ID / UTR <small>The 12-digit UPI reference number shown after paying</small>
              <input value={txn} onChange={(e) => setTxn(e.target.value)} autoComplete="off" placeholder="e.g. 412345678901" /><E k="txn" />
            </label>
            <label>Payment screenshot <small>Must show the amount, date and transaction ID</small>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onReceipt} /><E k="receipt" />
            </label>
            {preview && /* eslint-disable-next-line @next/next/no-img-element */ <img className="pr-receipt" src={preview} alt="Your receipt preview" />}
          </div>
        </section>
      )}

      {name === "Review" && (
        <section className="pr-pane">
          <h3>Review and submit</h3>
          <dl className="pr-dl">
            <div><dt>Team</dt><dd>{team.name} ({team.theme})</dd></div>
            <div><dt>Category</dt><dd>{due ? "Balance payment" : concession ? "IEEE PES/CAS concession" : "Standard fee"}</dd></div>
            {concession && <div><dt>IEEE membership</dt><dd>{ieeeId.replace(/\s+/g, "")} · {holder?.full_name}</dd></div>}
            <div><dt>Amount</dt><dd><b>{rs(amount)}</b></dd></div>
            <div><dt>Transaction ID</dt><dd>{txn.trim()}</dd></div>
          </dl>
          {preview && /* eslint-disable-next-line @next/next/no-img-element */ <img className="pr-receipt" src={preview} alt="Your receipt" />}
          <label className="pr-declare">
            <input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} />
            <span>I confirm that the details above are correct and the receipt is genuine.{concession && " I confirm that the member named holds an IEEE PES or IEEE CAS society membership."} I understand that a false claim can lead to the payment being rejected or the team being disqualified, and I agree to the <Link className="link" href="/terms" target="_blank">Terms &amp; Conditions</Link> and the <Link className="link" href="/privacy" target="_blank">Privacy Policy</Link>.</span>
          </label>
          <E k="declared" />
        </section>
      )}

      {fail && <p className="pr-fail" role="alert">{fail}</p>}

      <div className="pr-nav">
        {step > 0 && <button type="button" className="btn btn-line" onClick={() => { setErrs({}); setStep(step - 1); }} disabled={busy}><span>Back</span></button>}
        {name !== "Review" ? (
          <button type="button" className="btn btn-go" onClick={next}><span>Continue</span></button>
        ) : (
          <button type="button" className="btn btn-go" onClick={submit} disabled={busy || !declared || !ready} aria-busy={busy}><span>{busy && <Spinner />}{busy ? "Submitting…" : "Submit payment"}</span></button>
        )}
      </div>
    </div>
  );
}
