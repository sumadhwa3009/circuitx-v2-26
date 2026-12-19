import { XFactorWatch } from "./XFactorWatch";

export type XF = { assigned: boolean; revealed: boolean; title?: string; body?: string };

/** Shows nothing at all until the reveal, so there is no hint of it beforehand. */
export function XFactorCard({ xf }: { xf: XF }) {
  if (!xf.assigned) return null;
  if (!xf.revealed) return <XFactorWatch />;
  return (
    <section className="pr-card xf" aria-live="polite">
      <p className="pr-code">X-Factor challenge</p>
      <h2>{xf.title}</h2>
      <p>{xf.body}</p>
      <p className="pr-muted">This is your team&apos;s challenge. Build it into your project and be ready to demonstrate it at the final presentation.</p>
    </section>
  );
}
