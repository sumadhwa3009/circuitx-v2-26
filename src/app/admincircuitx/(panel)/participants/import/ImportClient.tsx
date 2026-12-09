"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { Download, Upload } from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";
import { TEMPLATE_CSV, buildImport, type ImportPreview, type Issue, type RawRow } from "@/lib/participants/import";
import { importShortlist, type ImportSummary } from "../actions";

const MAX_BYTES = 2 * 1024 * 1024;

export function ImportClient() {
  const router = useRouter();
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<RawRow[]>([]);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [serverIssues, setServerIssues] = useState<Issue[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<ImportSummary | null>(null);

  function reset() {
    setFileName(""); setRows([]); setPreview(null); setProblem(null); setServerIssues(null); setDone(null);
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    reset();
    if (f.size > MAX_BYTES) { setProblem("That file is too large. Export only the shortlisted rows."); return; }
    setFileName(f.name);
    Papa.parse<RawRow>(f, {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: (h) => h.trim(),
      complete: (res) => {
        const data = res.data;
        if (!data.length) { setProblem("The file has no rows."); return; }
        setRows(data);
        setPreview(buildImport(data));
      },
      error: () => setProblem("Could not read that file. Use a .csv export."),
    });
  }

  async function confirm() {
    if (!preview || busy) return;
    setBusy(true); setProblem(null); setServerIssues(null);
    try {
      const res = await importShortlist({ rows, fileName });
      if (res.ok) { setDone(res.summary); router.refresh(); }
      else { setProblem(res.error ?? "The server found problems in the file."); setServerIssues(res.issues ?? null); }
    } catch {
      setProblem("Something went wrong. Nothing was saved. Please try again.");
    } finally { setBusy(false); }
  }

  if (done) {
    return (
      <section className="acard pt-done">
        <h2>Import complete</h2>
        <ul>
          <li><b>{done.teamsCreated}</b> teams added, <b>{done.teamsUpdated}</b> updated</li>
          <li><b>{done.participantsCreated}</b> people added, <b>{done.participantsUpdated}</b> updated</li>
        </ul>
        <div className="pt-actions">
          <Link href="/admincircuitx/participants" className="ab ab-pri">View the teams</Link>
          <button type="button" className="ab ab-ghost" onClick={reset}>Import another file</button>
        </div>
      </section>
    );
  }

  const issues = serverIssues ?? preview?.issues ?? [];
  const errors = issues.filter((i) => i.level === "error");
  const warnings = issues.filter((i) => i.level === "warning");
  const blocked = !preview || preview.errors > 0 || preview.teams.length === 0;

  return (
    <>
      <section className="acard pt-up">
        <h2>Import the shortlist</h2>
        <p className="amuted">
          Export the shortlisted and waitlisted teams from Unstop, add a <b>Theme</b> column (CX01 or CX02) in Excel, and make sure the <b>Status</b> column says Shortlisted or Waitlisted. Save as CSV and upload it here.
          You will see a preview first. Nothing is saved until you confirm, and re-uploading a corrected file updates people instead of duplicating them.
        </p>
        <div className="pt-actions">
          <label className="ab ab-pri pt-file">
            <Upload size={16} aria-hidden="true" />{fileName ? "Choose a different file" : "Choose CSV file"}
            <input type="file" accept=".csv,text/csv" onChange={onFile} />
          </label>
          <a className="ab ab-ghost" download="circuitx-shortlist-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE_CSV)}`}>
            <Download size={16} aria-hidden="true" />Download a template
          </a>
        </div>
        {fileName && <p className="pt-fname">{fileName}</p>}
      </section>

      {problem && <p className="aalert" role="alert">{problem}</p>}

      {preview && (
        <>
          <div className="astats mb">
            <div className="astat"><span>Teams ready</span><b>{preview.teams.length}</b></div>
            <div className="astat"><span>People</span><b>{preview.participants}</b></div>
            <div className="astat"><span>Waitlisted teams</span><b>{preview.waitlisted}</b></div>
            <div className="astat"><span>CX01 teams</span><b>{preview.byTheme.CX01}</b></div>
            <div className="astat"><span>CX02 teams</span><b>{preview.byTheme.CX02}</b></div>
            <div className={`astat ${errors.length ? "warn" : "good"}`}><span>Errors</span><b>{errors.length}</b></div>
          </div>

          {errors.length > 0 && (
            <section className="acard pt-issues err">
              <h2>Fix these and upload again</h2>
              <ul>{errors.map((i, n) => <li key={n}>{i.row ? <b>Row {i.row}: </b> : null}{i.message}</li>)}</ul>
            </section>
          )}
          {warnings.length > 0 && (
            <section className="acard pt-issues warn">
              <h2>For your attention</h2>
              <ul>{warnings.map((i, n) => <li key={n}>{i.row ? <b>Row {i.row}: </b> : null}{i.message}</li>)}</ul>
            </section>
          )}

          {preview.teams.length > 0 && (
            <section className="pt-prev">
              <h2>Teams in this file</h2>
              {preview.teams.map((t) => (
                <details key={t.regn_id} className="pt-pteam">
                  <summary>
                    <span><b>{t.name}</b> <small>Regn ID {t.regn_id}</small></span>
                    <span className="pt-tags"><span className={`pt-tag th-${t.theme}`}>{t.theme}</span>{t.status === "waitlisted" && <span className="apill wait">Waitlist</span>}<span className="amuted">{t.members.length} members</span></span>
                  </summary>
                  <ul>
                    {t.members.map((m) => (
                      <li key={m.email}><b>{m.full_name}</b>{m.is_leader && <span className="apill approved pt-lead">Leader</span>}<small className="amuted"> {m.email} · {m.phone}{m.college ? ` · ${m.college}` : ""}</small></li>
                    ))}
                  </ul>
                </details>
              ))}
            </section>
          )}

          <div className="pt-confirm">
            <button type="button" className="ab ab-pri" onClick={confirm} disabled={blocked || busy} aria-busy={busy}>
              {busy && <Spinner />}{busy ? "Importing…" : `Import ${preview.teams.length} ${preview.teams.length === 1 ? "team" : "teams"} (${preview.participants} people)`}
            </button>
            {blocked && !busy && preview.teams.length === 0 && errors.length === 0 && <span className="amuted">There are no shortlisted teams to import.</span>}
            {errors.length > 0 && <span className="amuted">Importing is switched off until the errors are fixed.</span>}
          </div>
        </>
      )}
    </>
  );
}
