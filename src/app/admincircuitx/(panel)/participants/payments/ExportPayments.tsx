"use client";
import { useState } from "react";
import { Download } from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";
import { STATE_LABEL, received, teamState } from "@/lib/participants/payments";
import { getPaymentExport } from "./exportData";

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "");

/** Receipt as a JPEG small enough to keep the workbook light but still readable. */
async function receipt(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("receipt");
  const bmp = await createImageBitmap(await res.blob());
  const k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return { data: c.toDataURL("image/jpeg", 0.8), ratio: c.height / c.width };
}

/** The prebuilt browser bundle: importing plain "exceljs" pulls in Node modules such as fs and breaks the build. */
async function loadExcel() {
  const mod = await import("exceljs/dist/exceljs.min.js");
  return (mod as unknown as { default?: typeof mod }).default ?? mod;
}

export function ExportPayments() {
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  async function run() {
    setBusy("Loading…"); setNote("");
    try {
      const [{ teams, pays }, ExcelJS] = await Promise.all([getPaymentExport(), loadExcel()]);
      const wb = new ExcelJS.Workbook();
      const summary = wb.addWorksheet("Teams", { views: [{ state: "frozen", ySplit: 1 }] });
      const tx = wb.addWorksheet("Transactions", { views: [{ state: "frozen", ySplit: 1 }] });
      const cols = (list: [string, number][]) => list.map(([header, width]) => ({ header, width }));
      summary.columns = cols([["Regn ID", 14], ["Team", 24], ["Theme", 8], ["Team status", 14], ["Payment", 13], ["Total received (₹)", 18], ["Balance due (₹)", 16], ["Awaiting review (₹)", 19], ["Transaction IDs", 34], ["Leader", 22], ["Leader phone", 14], ["Leader email", 30]]);
      tx.columns = cols([["Regn ID", 14], ["Team", 24], ["Payment no.", 12], ["Amount (₹)", 12], ["Status", 13], ["Category", 17], ["Transaction ID", 22], ["Submitted (IST)", 22], ["Submitted by", 30], ["IEEE ID", 12], ["IEEE member", 22], ["Reviewed by", 28], ["Reviewed (IST)", 22], ["Note", 30], ["Receipt link", 18], ["Receipt image", 32]]);

      let missing = 0, done = 0;
      for (const t of teams) {
        const mine = pays.filter((p) => p.team_id === t.id);
        const lead = t.participants.find((m) => m.is_leader);
        summary.addRow([t.regn_id, t.name, t.theme, t.status,
          mine.length ? STATE_LABEL[teamState(mine)] : t.fee_status,
          received(mine), t.fee_due ?? 0,
          mine.reduce((n, p) => n + (p.status === "pending" ? p.amount : 0), 0),
          mine.filter((p) => p.status !== "rejected").map((p) => p.txn_id).join(", "),
          lead?.full_name ?? "", lead?.phone ?? "", lead?.email ?? ""]);

        for (const [i, p] of mine.entries()) {
          setBusy(`Receipts ${++done}/${pays.length}`);
          const row = tx.addRow([t.regn_id, t.name, i + 1, p.amount,
            p.status === "partial" ? "Part paid" : STATE_LABEL[p.status],
            mine.slice(0, i).some((x) => x.status === "partial") ? "Balance" : p.concession ? "IEEE concession" : "Standard",
            p.txn_id, when(p.created_at), p.submitted_by_email, p.ieee_member_id ?? "",
            t.participants.find((m) => m.id === p.ieee_participant_id)?.full_name ?? "",
            p.reviewed_by ?? "", when(p.reviewed_at), p.review_note ?? ""]);
          const link = row.getCell(15);
          link.value = { text: "Open receipt", hyperlink: `${location.origin}/admincircuitx/participants/payments/receipt/${p.id}` };
          link.font = { color: { argb: "FF0563C1" }, underline: true };
          row.alignment = { vertical: "top", wrapText: true };
          try {
            const img = await receipt(p.receipt_url ?? "");
            const width = Math.min(200, 320 / img.ratio);
            tx.addImage(wb.addImage({ base64: img.data, extension: "jpeg" }), { tl: { col: 15, row: row.number - 1 }, ext: { width, height: width * img.ratio }, editAs: "oneCell" } as never);
            row.height = width * img.ratio * 0.75 + 6;
          } catch {
            row.getCell(16).value = "Not available";
            missing++;
          }
        }
      }

      const n = teams.length;
      if (n) {
        const total = summary.addRow(["", "TOTAL"]);
        for (const [c, col] of [[6, "F"], [7, "G"], [8, "H"]] as const) total.getCell(c).value = { formula: `SUM(${col}2:${col}${n + 1})` } as never;
        total.font = { bold: true };
      }
      [summary, tx].forEach((s) => { s.getRow(1).font = { bold: true }; });

      const url = URL.createObjectURL(new Blob([(await wb.xlsx.writeBuffer()) as unknown as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url; a.download = `circuitx-payments-${new Date().toISOString().slice(0, 10)}.xlsx`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (missing) setNote(`${missing} receipt(s) could not be loaded.`);
    } catch {
      setNote("Export failed. Please try again.");
    } finally { setBusy(""); }
  }

  return (
    <div className="pt-actions" style={{ alignItems: "center", marginBottom: 16 }}>
      <button type="button" className="ab ab-pri" onClick={run} disabled={!!busy} aria-busy={!!busy}>
        {busy ? <><Spinner />{busy}</> : <><Download size={16} aria-hidden="true" />Export payments (Excel)</>}
      </button>
      {note && <span className="amuted" role="status">{note}</span>}
    </div>
  );
}
