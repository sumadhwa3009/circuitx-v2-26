export type PayStatus = "pending" | "approved" | "partial" | "rejected";
type P = { status: PayStatus; amount: number };

/** Money actually accepted: approved payments plus short ones. */
export const received = (ps: P[]) => ps.reduce((n, p) => n + (p.status === "approved" || p.status === "partial" ? p.amount : 0), 0);

/** One state per team, however many transactions it made. */
export const teamState = (ps: P[]): PayStatus =>
  (["pending", "approved", "partial"] as const).find((s) => ps.some((p) => p.status === s)) ?? "rejected";

export const STATE_LABEL: Record<PayStatus, string> = { pending: "To review", approved: "Paid", partial: "Balance due", rejected: "Rejected" };
