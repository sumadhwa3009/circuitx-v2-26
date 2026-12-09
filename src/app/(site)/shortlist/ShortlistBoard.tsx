"use client";
import { useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Search, X, Users, Hourglass, SearchX } from "lucide-react";
import { THEMES, THEME_NAMES, type Theme } from "@/lib/participants/import";

export type Row = {
  team_name: string;
  theme: Theme;
  bucket: "shortlist" | "waitlist";
  waitlist_rank: number | null;
  leader_name: string | null;
};

type ThemeFilter = "all" | Theme;
type View = "all" | "shortlist" | "waitlist";

const pad = (n: number) => String(n).padStart(2, "0");
const initials = (n: string) => n.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Wraps the part of `text` that matches the search in <mark>. */
function hl(text: string, q: string): ReactNode {
  if (!q) return text;
  const parts = text.split(new RegExp(`(${esc(q)})`, "ig"));
  return parts.map((p, i) => (p.toLowerCase() === q.toLowerCase() ? <mark key={i}>{p}</mark> : p));
}

function Card({ n, r, q }: { n: number | string; r: Row; q: string }) {
  return (
    <li className={`sl-card th-${r.theme}`}>
      <span className="sl-no" aria-hidden="true">{typeof n === "number" ? pad(n) : n}</span>
      <div className="sl-body">
        <h3>{hl(r.team_name, q)}</h3>
        {r.leader_name && (
          <p className="sl-leader">
            <span className="sl-av" aria-hidden="true">{initials(r.leader_name)}</span>
            <span><small>Team leader</small>{hl(r.leader_name, q)}</span>
          </p>
        )}
        <div className="sl-tags">
          <span className="sl-tag th">{r.theme}</span>
          <span className={`sl-tag st-${r.bucket}`}>{r.bucket === "waitlist" ? "Waitlisted" : "Shortlisted"}</span>
        </div>
      </div>
    </li>
  );
}

export function ShortlistBoard({ rows }: { rows: Row[] }) {
  const [q, setQ] = useState("");
  const [theme, setTheme] = useState<ThemeFilter>("all");
  const [view, setView] = useState<View>("all");
  const input = useRef<HTMLInputElement>(null);

  const term = q.trim();
  const hasWait = rows.some((r) => r.bucket === "waitlist");

  // search applies first; the chip counts then show how many teams each filter would give
  const searched = useMemo(() => {
    const t = term.toLowerCase();
    return t ? rows.filter((r) => r.team_name.toLowerCase().includes(t) || (r.leader_name ?? "").toLowerCase().includes(t)) : rows;
  }, [rows, term]);

  const inView = (r: Row) => view === "all" || r.bucket === view;
  const inTheme = (r: Row) => theme === "all" || r.theme === theme;
  const filtered = searched.filter((r) => inView(r) && inTheme(r));

  const themeCount = (th: ThemeFilter) => searched.filter((r) => inView(r) && (th === "all" || r.theme === th)).length;
  const viewCount = (v: View) => searched.filter((r) => inTheme(r) && (v === "all" || r.bucket === v)).length;

  const shortlisted = rows.filter((r) => r.bucket === "shortlist");
  const stats = [
    { k: "Shortlisted", v: shortlisted.length },
    ...THEMES.map((th) => ({ k: th, v: shortlisted.filter((r) => r.theme === th).length, th })),
    ...(hasWait ? [{ k: "Waitlisted", v: rows.length - shortlisted.length }] : []),
  ];

  const filtering = term !== "" || theme !== "all" || view !== "all";
  const reset = () => { setQ(""); setTheme("all"); setView("all"); input.current?.focus(); };

  const themesShown = THEMES.filter((th) => theme === "all" || theme === th);
  const waitShown = view !== "shortlist" ? filtered.filter((r) => r.bucket === "waitlist") : [];

  return (
    <>
      <dl className="sl-stats">
        {stats.map((s) => (
          <div key={s.k} className={`sl-stat${"th" in s ? ` th-${s.th}` : ""}`}>
            <dd>{s.v}</dd>
            <dt>{s.k}</dt>
          </div>
        ))}
      </dl>

      <div className="sl-bar" role="search">
        <label className="sl-search">
          <Search size={18} aria-hidden="true" />
          <span className="sr">Search by team name or team leader</span>
          <input
            ref={input}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") setQ(""); }}
            placeholder="Search team or leader name"
            maxLength={80}
            autoComplete="off"
            spellCheck={false}
          />
          {q && (
            <button type="button" className="sl-clear" aria-label="Clear search" onClick={() => { setQ(""); input.current?.focus(); }}>
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </label>

        <div className="sl-filters">
          <div className="sl-chips" role="group" aria-label="Filter by theme">
            <button type="button" aria-pressed={theme === "all"} className="sl-chip" onClick={() => setTheme("all")}>
              All themes <em>{themeCount("all")}</em>
            </button>
            {THEMES.map((th) => (
              <button key={th} type="button" aria-pressed={theme === th} className={`sl-chip th-${th}`} onClick={() => setTheme(theme === th ? "all" : th)}>
                {th} <em>{themeCount(th)}</em>
              </button>
            ))}
          </div>

          {hasWait && (
            <div className="sl-chips" role="group" aria-label="Filter by status">
              {(["all", "shortlist", "waitlist"] as View[]).map((v) => (
                <button key={v} type="button" aria-pressed={view === v} className="sl-chip sl-chip-st" onClick={() => setView(v)}>
                  {v === "all" ? "Everyone" : v === "shortlist" ? "Shortlisted" : "Waitlisted"} <em>{viewCount(v)}</em>
                </button>
              ))}
            </div>
          )}
        </div>

        <p className="sl-count" aria-live="polite">
          Showing <b>{filtered.length}</b> of {rows.length} {rows.length === 1 ? "team" : "teams"}
          {filtering && <button type="button" className="sl-reset" onClick={reset}>Reset filters</button>}
        </p>
      </div>

      {filtered.length === 0 ? (
        <div className="sl-none" role="status">
          <SearchX size={40} aria-hidden="true" />
          <h2>No teams found</h2>
          <p>{term ? <>Nothing matches &ldquo;{term}&rdquo; with these filters. Check the spelling or try the team leader&apos;s name.</> : "No teams match these filters."}</p>
          <button type="button" className="btn btn-line" onClick={reset}><span>Reset filters</span></button>
        </div>
      ) : (
        <>
          {view !== "waitlist" && themesShown.map((th) => {
            const list = filtered.filter((r) => r.bucket === "shortlist" && r.theme === th);
            if (!list.length) return null;
            return (
              <section className={`sl-theme th-${th}`} key={th} aria-labelledby={`sl-h-${th}`}>
                <div className="sl-head">
                  <div>
                    <p className="sl-code"><Users size={14} aria-hidden="true" />{th === "CX01" ? "Theme 1" : "Theme 2"} · {th}</p>
                    <h2 id={`sl-h-${th}`}>{THEME_NAMES[th]}</h2>
                  </div>
                  <span className="sl-badge">{list.length} {list.length === 1 ? "team" : "teams"}</span>
                </div>
                <ol className="sl-grid">
                  {list.map((r, i) => <Card key={`${th}-${r.team_name}`} n={i + 1} r={r} q={term} />)}
                </ol>
              </section>
            );
          })}

          {waitShown.length > 0 && (
            <section className="sl-theme sl-wl" aria-labelledby="sl-h-wl">
              <div className="sl-head">
                <div>
                  <p className="sl-code"><Hourglass size={14} aria-hidden="true" />Waitlist</p>
                  <h2 id="sl-h-wl">Next in line</h2>
                </div>
                <span className="sl-badge">{waitShown.length} {waitShown.length === 1 ? "team" : "teams"}</span>
              </div>
              <p className="sl-lead">If a shortlisted team withdraws or does not pay the Round 2 fee in time, the next waitlisted team in its theme is offered the place, in the order shown.</p>
              {themesShown.map((th) => {
                const list = waitShown
                  .filter((r) => r.theme === th)
                  .sort((a, b) => (a.waitlist_rank ?? 99) - (b.waitlist_rank ?? 99) || a.team_name.localeCompare(b.team_name));
                if (!list.length) return null;
                return (
                  <div key={th} className={`sl-sub th-${th}`}>
                    <h3 className="sl-subh">{th} · {THEME_NAMES[th]}</h3>
                    <ol className="sl-grid">
                      {list.map((r, i) => <Card key={`w-${th}-${r.team_name}`} n={r.waitlist_rank ?? `W${i + 1}`} r={r} q={term} />)}
                    </ol>
                  </div>
                );
              })}
            </section>
          )}
        </>
      )}
    </>
  );
}