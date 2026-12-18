"use client";
import { useRef } from "react";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react";
import { Download } from "lucide-react";

type Props = { code: string; name: string; team: string; theme: string; role: string };

function loadBrandLogo() {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load the CircuitX logo"));
    image.src = "/brand/circuitx-logo.png";
  });
}

/** The signed-in person's own pass, with a PNG download drawn on a canvas (no extra libraries). */
export function MyPass({ code, name, team, theme, role }: Props) {
  const qr = useRef<HTMLCanvasElement>(null);

  async function download() {
    const src = qr.current;
    if (!src) return;
    const logo = await loadBrandLogo();
    const W = 1080, H = 1500;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d")!;
    const font = getComputedStyle(document.body).getPropertyValue("--font-display").trim() || "Arial Narrow, sans-serif";
    const mono = getComputedStyle(document.body).getPropertyValue("--font-mono").trim() || "monospace";
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#12204d"); bg.addColorStop(1, "#04061a");
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.fillStyle = "#ffb347"; g.fillRect(0, 0, W, 16);
    g.textAlign = "center";
    // The PNG source includes transparent margins; crop them so the brand mark is visually centred above the title.
    g.drawImage(logo, 390, 180, 1400, 360, 360, 25, 360, 93);
    g.fillStyle = "#19e68c"; g.font = `700 44px ${font}`; g.fillText("CIRCUITX'26  ·  EVENT PASS", W / 2, 175);
    let size = 110;
    do { g.font = `800 ${size}px ${font}`; size -= 4; } while (g.measureText(name.toUpperCase()).width > W - 120 && size > 40);
    g.fillStyle = "#fff"; g.fillText(name.toUpperCase(), W / 2, 290);
    g.fillStyle = "#ffb347"; g.font = `700 56px ${font}`; g.fillText(team.toUpperCase(), W / 2, 370);
    g.fillStyle = "#aeb8c7"; g.font = `600 38px ${font}`; g.fillText(`${theme}  ·  ${role}`, W / 2, 430);
    g.fillStyle = "#fff"; g.fillRect(160, 500, 760, 760);
    g.imageSmoothingEnabled = false;
    g.drawImage(src, 200, 540, 680, 680);
    g.fillStyle = "#fff"; g.font = `500 60px ${mono}`; g.fillText(code, W / 2, 1345);
    g.fillStyle = "#aeb8c7"; g.font = `500 34px ${font}`; g.fillText("19-20 December 2026  ·  BMSIT&M", W / 2, 1430);
    c.toBlob((b) => {
      if (!b) return;
      const url = URL.createObjectURL(b);
      const a = document.createElement("a");
      a.href = url; a.download = `circuitx-pass-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, "image/png");
  }

  return (
    <section className="pr-card mp">
      <div className="mp-ticket">
        <div className="mp-info">
          <p className="pr-code">Your event pass</p>
          <h2>{name}</h2>
          <p className="mp-team">{team}</p>
          <p className="mp-tags"><span>{theme}</span><span>{role}</span></p>
          <p className="pr-muted">Personal to you. Show it at entry and at food counters. Save it to your phone in case the venue network is slow.</p>
          <button type="button" className="btn btn-go" onClick={download}><span className="mp-btn"><Download size={17} aria-hidden="true" />Download pass (PNG)</span></button>
        </div>
        <div className="mp-qr">
          <QRCodeSVG value={code} size={220} level="M" role="img" aria-label={`Event pass QR code for ${name}`} />
          <code>{code}</code>
        </div>
      </div>
      <QRCodeCanvas ref={qr} value={code} size={680} level="M" style={{ display: "none" }} />
    </section>
  );
}
