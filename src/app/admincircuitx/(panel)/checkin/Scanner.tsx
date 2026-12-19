"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { createClient } from "@/lib/supabase/client";
import type { Scan } from "./actions";

export type Point = { key: string; label: string; done: number; expected: number };
type Detector = { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> };

const TEXT: Record<Scan["result"], string> = {
  ok: "Allowed", limit: "Limit reached", undone: "Undone", nothing: "Nothing to undo",
  not_found: "Pass not recognised", not_confirmed: "Team not confirmed", error: "Not saved. Check the network and scan again",
};

export function Scanner({ points }: { points: Point[] }) {
  const [pts, setPts] = useState(points);
  const [point, setPoint] = useState(points[0]?.key ?? "");
  const [on, setOn] = useState(false);
  const [res, setRes] = useState<Scan | null>(null);
  const [typed, setTyped] = useState("");
  const [camError, setCamError] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const busy = useRef(false);
  const sent = useRef("");
  const last = useRef({ code: "", at: 0 });

  // Straight from the browser to the database: one round trip. The database function checks the volunteer's permission itself.
  const call = useCallback(async (fn: "scan_pass" | "undo_scan", code: string) => {
    sent.current = code;
    try {
      const { data, error } = await createClient().rpc(fn, { p_code: code.slice(0, 200), p_checkpoint: point });
      const r = (error ? { result: "error" } : data) as Scan;
      setRes(r);
      if (r.result === "ok" || r.result === "undone") {
        const d = r.result === "ok" ? 1 : -1;
        setPts((p) => p.map((x) => (x.key === point ? { ...x, done: Math.max(0, x.done + d) } : x)));
      }
      if (r.result === "error") last.current.code = "";
      navigator.vibrate?.(r.result === "ok" ? 60 : [60, 40, 60]);
    } catch { setRes({ result: "error" }); last.current.code = ""; }
  }, [point]);

  const send = useCallback(async (code: string) => {
    if (busy.current) return;
    busy.current = true;
    await call("scan_pass", code);
    busy.current = false;
  }, [call]);

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null, dead = false, timer = 0;
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    const det = BD ? new BD({ formats: ["qr_code"] }) : null; // built into Chrome on Android: much faster than a JS decoder
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

    async function read(v: HTMLVideoElement) {
      if (det) return (await det.detect(v))[0]?.rawValue;
      const k = Math.min(1, 640 / v.videoWidth); // decode a small frame, not full HD
      canvas.width = Math.round(v.videoWidth * k); canvas.height = Math.round(v.videoHeight * k);
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data;
    }

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } });
        const v = video.current;
        if (dead || !v) { stream.getTracks().forEach((t) => t.stop()); return; }
        v.srcObject = stream; await v.play();
        const loop = async () => {
          if (dead) return;
          if (v.videoWidth && !busy.current) {
            const code = await read(v).catch(() => undefined);
            if (code) {
              const now = Date.now();
              const same = code === last.current.code && now - last.current.at < 4000; // a pass held in view counts once
              last.current = { code, at: now };
              if (!same) void send(code);
            }
          }
          timer = window.setTimeout(loop, 60);
        };
        void loop();
      } catch { setCamError(true); setOn(false); }
    })();
    return () => { dead = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [on, send]);

  return (
    <div className="ck">
      <div className="ck-points" role="group" aria-label="What are you scanning for">
        {pts.map((p) => (
          <button key={p.key} type="button" className={`ab ${p.key === point ? "ab-pri" : "ab-ghost"}`} aria-pressed={p.key === point}
            onClick={() => { setPoint(p.key); setRes(null); last.current.code = ""; }}>{p.label} {p.done}/{p.expected}</button>
        ))}
      </div>
      <div className={`ck-result ${res?.result ?? ""}`} role="status">
        {res ? <><b>{TEXT[res.result]}</b>{res.name && <span>{res.name}, {res.team}</span>}
          {res.max !== undefined && <span>{res.per_team ? "Team pool: " : ""}{res.used} of {res.max} used</span>}
          {res.result === "ok" && <button type="button" className="ab ab-ghost ab-sm" onClick={() => void call("undo_scan", sent.current)}>Undo this scan</button>}</>
          : <span>Ready to scan</span>}
      </div>
      <video ref={video} className="ck-video" playsInline muted hidden={!on} />
      <button type="button" className="ab ab-ghost" onClick={() => { setCamError(false); setOn(!on); }}>{on ? "Stop camera" : "Start camera"}</button>
      {camError && <p className="aalert" role="alert">Camera blocked. Allow it in the browser, or type below.</p>}
      <form className="ck-manual" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { void send(typed); setTyped(""); } }}>
        <input className="ainput" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Pass code or email" aria-label="Pass code or email" />
        <button className="ab ab-ghost" type="submit">Submit</button>
      </form>
    </div>
  );
}
