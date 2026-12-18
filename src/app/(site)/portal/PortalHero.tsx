import { CalendarDays, MapPin } from "lucide-react";
import { event } from "@/config/event";
import { Countdown } from "@/components/Countdown";

const STEPS = ["Shortlisted", "Fee submitted", "Fee approved", "Pass ready"];

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date())) % 24;
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** stage = how many steps are done (0 to 4). */
export function PortalHero({ first, team, regn, theme, status, stage }: { first: string; team: string; regn: string; theme: string; status: string; stage: number }) {
  return (
    <section className="ph">
      <div className="ph-top">
        <div>
          <p className="pr-code">Regn ID {regn}</p>
          <h2>{greeting()}, {first}.</h2>
          <p className="pr-muted">{team} · {theme}</p>
        </div>
        <span className={`pr-pill ${status}`}>{status}</span>
      </div>
      <ol className="ph-steps" aria-label="Your progress">
        {STEPS.map((s, i) => <li key={s} className={i < stage ? "done" : i === stage ? "now" : ""} aria-current={i === stage ? "step" : undefined}><span>{i < stage ? "✓" : i + 1}</span>{s}</li>)}
      </ol>
      <div className="ph-grid">
        <div className="hero-clock"><Countdown /></div>
        <ul className="ph-facts">
          <li><CalendarDays size={18} aria-hidden="true" />{event.dates.label}</li>
          <li><MapPin size={18} aria-hidden="true" /><a href={event.venue.mapUrl} target="_blank" rel="noopener noreferrer">{event.venue.name}, {event.venue.block}</a></li>
        </ul>
      </div>
    </section>
  );
}
