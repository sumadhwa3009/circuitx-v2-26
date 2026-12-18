"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { scanPass, undoScan, type Scan } from "./actions";

export type Point = { key: string; label: string; done: number; expected: number };

const TEXT: Record<Scan["result"], string> = {
  ok: "Allowed", limit: "Limit reached", undone: "Undone", nothing: "Nothing to undo", not_found: "Pass not recognised",
  not_confirmed: "Team not confirmed", error: "Not saved. Check the network and scan again",
};

export function Scanner({ points }: { points: Point[] }) {
  const [point, setPoint] = useState(points[0]?.key ?? "");
  const [on, setOn] = useState(false);
  const [res, setRes] = useState<Scan | null>(null);
  const [typed, setTyped] = useState("");
  const [camError, setCamError] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const busy = useRef(false);
  const sent = useRef("");
  const last = useRef({ code: "", at: 0 });

  const send = useCallback(async (code: string) => {
    if (busy.current) return;
    busy.current = true;
    sent.current = code;
    try {
      const r = await scanPass(code, point);
      setRes(r);
      if (r.result === "error") last.current.code = "";
      navigator.vibrate?.(r.result === "ok" ? 80 : [80, 60, 80]);
    } catch { setRes({ result: "error" }); last.current.code = ""; }
    finally { busy.current = false; }
  }, [point]);

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null, timer = 0, dead = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        const v = video.current;
        if (dead || !v) { stream.getTracks().forEach((t) => t.stop()); return; }
        v.srcObject = stream; await v.play();
        timer = window.setInterval(() => {
          if (!v.videoWidth || busy.current) return;
          canvas.width = v.videoWidth; canvas.height = v.videoHeight;
          ctx.drawImage(v, 0, 0);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(img.data, img.width, img.height)?.data;
          if (!code) return;
          const now = Date.now();
          // the same pass held in front of the camera counts once
          const same = code === last.current.code && now - last.current.at < 4000;
          last.current = { code, at: now };
          if (!same) void send(code);
        }, 200);
      } catch { setCamError(true); setOn(false); }
    })();
    return () => { dead = true; clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [on, send]);

  return (
    <div className="ck">
      <div className="ck-points" role="group" aria-label="What are you scanning for">
        {points.map((p) => (
          <button key={p.key} type="button" className={`ab ${p.key === point ? "ab-pri" : "ab-ghost"}`} aria-pressed={p.key === point}
            onClick={() => { setPoint(p.key); setRes(null); last.current.code = ""; }}>{p.label} {p.done}/{p.expected}</button>
        ))}
      </div>
      <div className={`ck-result ${res?.result ?? ""}`} role="status">
        {res ? <><b>{TEXT[res.result]}</b>{res.name && <span>{res.name}, {res.team}</span>}
          {res.max !== undefined && <span>{res.per_team ? "Team pool: " : ""}{res.used} of {res.max} used</span>}
          {res.result === "ok" && <button type="button" className="ab ab-ghost ab-sm" onClick={async () => { setRes(await undoScan(sent.current, point)); }}>Undo this scan</button>}</>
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
