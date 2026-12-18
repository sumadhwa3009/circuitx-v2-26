"use client";
import { QRCodeSVG } from "qrcode.react";

export function PassCards({ team, members }: { team: string; members: { id: string; full_name: string; pass_code: string }[] }) {
  return (
    <section className="pr-card">
      <h2>Event passes</h2>
      <p>Each member shows their own pass at entry and food counters. Take a screenshot in case the venue network is slow.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 18 }}>
        {members.map((m) => (
          <figure key={m.id} style={{ margin: 0, padding: 12, background: "#fff", color: "#04061a", textAlign: "center", width: 204 }}>
            <QRCodeSVG value={m.pass_code} size={180} level="M" role="img" aria-label={`Pass for ${m.full_name}`} />
            <figcaption><b>{m.full_name}</b><br />{team}<br /><code>{m.pass_code}</code></figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
