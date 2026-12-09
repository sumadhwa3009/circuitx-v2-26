/**
 * Reads the Unstop "shortlisted" CSV export (one row per participant) and turns it into teams.
 * Pure functions with no imports from the server or the browser, so the admin page uses it for the
 * preview and the server action runs the very same checks again before saving.
 */
export type Theme = "CX01" | "CX02";
export const THEMES: Theme[] = ["CX01", "CX02"];
export const THEME_NAMES: Record<Theme, string> = { CX01: "Powering a Sustainable Future", CX02: "Embedded Intelligence" };

export type RawRow = Record<string, string>;
export type MemberPayload = { full_name: string; email: string; phone: string; college: string | null; is_leader: boolean };
export type TeamStatus = "shortlisted" | "waitlisted";
export type TeamPayload = { regn_id: string; name: string; theme: Theme; status: TeamStatus; ppt_url: string | null; members: MemberPayload[] };
export type Issue = { level: "error" | "warning"; message: string; row?: number };
export type ImportPreview = {
  teams: TeamPayload[]; issues: Issue[]; errors: number; warnings: number;
  participants: number; skipped: number; waitlisted: number; byTheme: Record<Theme, number>;
};

export const TEAM_MIN = 2;
export const TEAM_MAX = 4;
export const MAX_ROWS = 500;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// Unstop column names, matched ignoring case, spaces and punctuation. Everything else in the file is ignored.
const ALIASES = {
  regn: ["regnid", "registrationid", "regno"],
  team: ["teamnamecandidatename", "teamname"],
  type: ["candidatetype"],
  name: ["candidatesname", "candidatename"],
  email: ["candidatesemail", "candidateemail"],
  phone: ["candidatesmobile", "candidatemobile", "candidatesphone"],
  college: ["candidatesorganisation", "candidatesorganization", "organisation", "organization", "college"],
  status: ["status"],
  theme: ["theme"],
} as const;
type Field = keyof typeof ALIASES;
type Cols = Partial<Record<Field | "ppt", string>>;

const LABEL: Record<Field, string> = {
  regn: "Regn ID", team: "Team Name / Candidate Name", type: "Candidate Type", name: "Candidate's Name",
  email: "Candidate's Email", phone: "Candidate's Mobile", college: "Candidate's Organisation", status: "Status", theme: "Theme",
};
const REQUIRED: Field[] = ["regn", "team", "type", "name", "email", "phone", "theme"];

export const TEMPLATE_HEADERS = ["Regn ID", "Team Name / Candidate Name", "Candidate Type", "Candidate's Name", "Candidate's Email", "Candidate's Mobile", "Candidate's Organisation", "Status", "Q1: Submit ppt here", "Theme"];
export const TEMPLATE_CSV =
  TEMPLATE_HEADERS.join(",") + "\n" +
  "1001,Team Alpha,Team Leader,Asha Rao,asha@example.com,9876543210,BMS Institute of Technology and Management,Shortlisted,https://example.com/alpha.pptx,CX01\n" +
  "1001,Team Alpha,Team Member,Ravi Kumar,ravi@example.com,9876543211,BMS Institute of Technology and Management,Shortlisted,https://example.com/alpha.pptx,CX01\n";

function resolveColumns(keys: string[]): Cols {
  const cols: Cols = {};
  for (const f of Object.keys(ALIASES) as Field[]) {
    cols[f] = keys.find((k) => (ALIASES[f] as readonly string[]).includes(norm(k)));
  }
  cols.ppt = keys.find((k) => {
    const n = norm(k);
    return n === "ppt" || n === "ppturl" || (n.startsWith("q") && n.includes("ppt"));
  });
  return cols;
}

function parseTheme(v: string): Theme | null {
  const n = norm(v);
  if (["cx01", "cx1", "t1", "theme1", "1"].includes(n)) return "CX01";
  if (["cx02", "cx2", "t2", "theme2", "2"].includes(n)) return "CX02";
  if (n.includes("sustainable")) return "CX01";
  if (n.includes("embedded")) return "CX02";
  return null;
}

function parsePhone(v: string): { value: string | null; excel: boolean } {
  const p = v.replace(/[\s\-().]/g, "").replace(/^(\+91|91|0)(?=\d{10}$)/, "");
  if (/^[6-9]\d{9}$/.test(p)) return { value: p, excel: false };
  return { value: null, excel: /\d[eE]\+?\d/.test(p) };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

type Group = {
  regn: string; names: string[]; themes: Set<Theme>; statuses: Set<TeamStatus>; ppt: string | null; ownRows: number[];
  members: MemberPayload[]; bad: boolean;
};

function finish(teams: TeamPayload[], issues: Issue[], skipped: number): ImportPreview {
  const byTheme: Record<Theme, number> = { CX01: 0, CX02: 0 };
  teams.forEach((t) => { byTheme[t.theme] += 1; });
  return {
    teams, issues, skipped, byTheme,
    errors: issues.filter((i) => i.level === "error").length,
    warnings: issues.filter((i) => i.level === "warning").length,
    participants: teams.reduce((n, t) => n + t.members.length, 0),
    waitlisted: teams.filter((t) => t.status === "waitlisted").length,
  };
}

export function buildImport(rows: RawRow[]): ImportPreview {
  const issues: Issue[] = [];
  if (rows.length > MAX_ROWS) {
    issues.push({ level: "error", message: `The file has ${rows.length} rows. The limit is ${MAX_ROWS} per upload.` });
    return finish([], issues, 0);
  }

  const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const col = resolveColumns(keys);
  const missing = REQUIRED.filter((f) => !col[f]);
  if (missing.length) {
    issues.push({ level: "error", message: `Column not found: ${missing.map((f) => LABEL[f]).join(", ")}. Check the header row of the file.` });
    return finish([], issues, 0);
  }

  const val = (raw: RawRow, key: string | undefined) => (key ? String(raw[key] ?? "").trim() : "");
  const groups = new Map<string, Group>();
  const emailRow = new Map<string, number>();
  let skipped = 0;

  rows.forEach((raw, idx) => {
    const row = idx + 2; // row 1 is the header, as in Excel
    const regn = val(raw, col.regn);
    const teamName = squash(val(raw, col.team));
    const fullName = squash(val(raw, col.name));
    const emailRaw = val(raw, col.email).toLowerCase();
    if (!regn && !teamName && !fullName && !emailRaw) return; // blank line

    // Status decides the list: "Shortlisted" or "Waitlisted". Anything else (rejected, pending...) is skipped.
    let rowStatus: TeamStatus = "shortlisted";
    if (col.status) {
      const st = val(raw, col.status);
      if (/wait/i.test(st)) rowStatus = "waitlisted";
      else if (!/shortlist/i.test(st)) { skipped += 1; return; }
    }

    const errs: string[] = [];
    if (!regn) errs.push("Regn ID is empty");
    if (!teamName) errs.push("Team name is empty");

    if (fullName.length < 2 || fullName.length > 100) errs.push("Name must be 2 to 100 characters");

    if (!EMAIL.test(emailRaw) || emailRaw.length > 200) errs.push("Email is not valid");
    else if (emailRow.has(emailRaw)) errs.push(`Email ${emailRaw} is already used on row ${emailRow.get(emailRaw)}`);

    const phone = parsePhone(val(raw, col.phone));
    if (!phone.value) errs.push(phone.excel ? "Mobile looks like Excel scientific notation (9.1E+9). Format that column as Text and export again" : "Mobile must be a 10-digit Indian number");

    const typeRaw = val(raw, col.type);
    const isLeader = /leader/i.test(typeRaw);
    if (!isLeader && !/member/i.test(typeRaw)) errs.push(`Candidate Type "${typeRaw}" should be Team Leader or Team Member`);

    const theme = parseTheme(val(raw, col.theme));
    if (!theme) errs.push(`Theme "${val(raw, col.theme)}" should be CX01 or CX02`);

    let ppt: string | null = null;
    const pptRaw = val(raw, col.ppt);
    if (pptRaw) {
      if (/^https?:\/\/\S+$/i.test(pptRaw) && pptRaw.length <= 500) ppt = pptRaw;
      else issues.push({ level: "warning", row, message: "PPT link is not a valid web address and was left out" });
    }

    if (!regn) { errs.forEach((m) => issues.push({ level: "error", row, message: m })); return; }

    let g = groups.get(regn);
    if (!g) { g = { regn, names: [], themes: new Set(), statuses: new Set(), ppt: null, ownRows: [], members: [], bad: false }; groups.set(regn, g); }
    g.statuses.add(rowStatus);
    g.ownRows.push(row);
    if (teamName) g.names.push(teamName);
    if (theme) g.themes.add(theme);
    if (ppt && !g.ppt) g.ppt = ppt;

    if (errs.length) {
      g.bad = true;
      errs.forEach((m) => issues.push({ level: "error", row, message: m }));
      return;
    }
    emailRow.set(emailRaw, row);
    g.members.push({ full_name: fullName, email: emailRaw, phone: phone.value!, college: squash(val(raw, col.college)).slice(0, 150) || null, is_leader: isLeader });
  });

  const teams: TeamPayload[] = [];
  groups.forEach((g) => {
    if (g.bad) return; // its row errors are already listed
    const name = g.names[0] ?? g.regn;
    const where = `Team "${name}" (Regn ID ${g.regn})`;
    let ok = true;
    if (g.themes.size !== 1) { issues.push({ level: "error", message: `${where}: its members have different themes` }); ok = false; }
    if (g.statuses.size > 1) { issues.push({ level: "error", message: `${where}: its members are marked both Shortlisted and Waitlisted` }); ok = false; }
    const leaders = g.members.filter((m) => m.is_leader).length;
    if (leaders !== 1) { issues.push({ level: "error", message: `${where} has ${leaders} leaders and needs exactly one` }); ok = false; }
    if (g.members.length < TEAM_MIN || g.members.length > TEAM_MAX) {
      issues.push({ level: "error", message: `${where} has ${g.members.length} members and needs ${TEAM_MIN} to ${TEAM_MAX}` });
      ok = false;
    }
    if (new Set(g.names.map((n) => n.toLowerCase())).size > 1) issues.push({ level: "warning", message: `${where}: members have slightly different team names. "${name}" was used` });
    if (ok) teams.push({ regn_id: g.regn, name, theme: [...g.themes][0], status: [...g.statuses][0] ?? "shortlisted", ppt_url: g.ppt, members: g.members });
  });

  const byName = new Map<string, string[]>();
  teams.forEach((t) => { const k = t.name.toLowerCase(); byName.set(k, [...(byName.get(k) ?? []), t.regn_id]); });
  byName.forEach((ids, k) => {
    if (ids.length > 1) issues.push({ level: "warning", message: `More than one team is called "${k}" (Regn IDs ${ids.join(", ")}). Check this is not a duplicate` });
  });

  if (skipped > 0) issues.push({ level: "warning", message: `${skipped} row${skipped === 1 ? " was" : "s were"} skipped because Status is neither Shortlisted nor Waitlisted` });

  teams.sort((a, b) => a.theme.localeCompare(b.theme) || a.name.localeCompare(b.name));
  return finish(teams, issues, skipped);
}
