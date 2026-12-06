"use client";
import { useEffect, useRef } from "react";

const COLORS = ["#19e68c", "#ffb347", "#ff5a2c", "#a5e91c", "#ffffff", "#2f6bff", "#ffd23f", "#a64bff"];
const HARD_STOP_MS = 14_000;
const LIFE_MS = 8_500;

type Piece = {
  x: number; y: number; vx: number; vy: number; w: number; h: number;
  rot: number; vr: number; flip: number; vflip: number; color: string; shape: 0 | 1 | 2; born: number;
};

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * Party-popper celebration for the end of the build: two corner poppers, a centre burst,
 * a second pop, then a shower from the top. Draws on a transparent canvas over the page and stops by itself.
 * Skipped when the visitor prefers reduced motion.
 */
export function Confetti({ onDone }: { onDone?: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext("2d")!;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { onDone?.(); return; }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = window.innerWidth, h = window.innerHeight;
    const size = () => {
      w = window.innerWidth; h = window.innerHeight;
      cv.width = w * dpr; cv.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    window.addEventListener("resize", size);

    const pieces: Piece[] = [];
    const now0 = performance.now();

    /** angle: degrees, 0 = right, 90 = up. */
    const pop = (x: number, y: number, angle: number, spread: number, count: number) => {
      const reach = h / 22; // launch speed that carries pieces up the screen
      for (let i = 0; i < count; i++) {
        const a = ((angle + rnd(-spread, spread)) * Math.PI) / 180;
        const sp = rnd(0.35, 1) * reach;
        const shape = (Math.random() < 0.18 ? 2 : Math.random() < 0.3 ? 1 : 0) as 0 | 1 | 2;
        pieces.push({
          x, y, vx: Math.cos(a) * sp, vy: -Math.sin(a) * sp,
          w: shape === 2 ? 3 : rnd(7, 13), h: shape === 2 ? rnd(18, 32) : rnd(10, 18),
          rot: rnd(0, Math.PI * 2), vr: rnd(-0.25, 0.25), flip: rnd(0, Math.PI * 2), vflip: rnd(0.1, 0.3),
          color: COLORS[(Math.random() * COLORS.length) | 0], shape, born: performance.now(),
        });
      }
    };
    const shower = (count: number) => {
      for (let i = 0; i < count; i++) {
        pop(rnd(0, w), rnd(-60, -10), -90, 12, 1);
        pieces[pieces.length - 1].vy = rnd(1, 4);
      }
    };

    const waves = [
      { t: 0, run: () => { pop(0, h, 62, 16, 95); pop(w, h, 118, 16, 95); } },
      { t: 260, run: () => pop(w / 2, h, 90, 34, 90) },
      { t: 950, run: () => { pop(0, h, 70, 14, 70); pop(w, h, 110, 14, 70); } },
      { t: 1700, run: () => shower(70) },
      { t: 2400, run: () => shower(50) },
    ];
    let next = 0;
    let last = now0;
    let raf = 0;
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", size);
      ctx.clearRect(0, 0, w, h);
      onDone?.();
    };

    const frame = (now: number) => {
      const dt = Math.min(3, (now - last) / 16.67);
      last = now;
      const elapsed = now - now0;
      while (next < waves.length && elapsed >= waves[next].t) waves[next++].run();

      ctx.clearRect(0, 0, w, h);
      for (let i = pieces.length - 1; i >= 0; i--) {
        const p = pieces[i];
        const age = now - p.born;
        p.vx *= Math.pow(0.965, dt);
        p.vy = p.vy * Math.pow(0.965, dt) + 0.28 * dt;
        p.x += p.vx * dt + Math.sin(p.flip) * 0.4 * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        p.flip += p.vflip * dt;
        if (age > LIFE_MS || (p.vy > 0 && p.y > h + 40)) { pieces.splice(i, 1); continue; }

        ctx.save();
        ctx.globalAlpha = age > LIFE_MS - 1500 ? Math.max(0, (LIFE_MS - age) / 1500) : 1;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.cos(p.flip)); // flipping paper look
        ctx.fillStyle = p.color;
        if (p.shape === 1) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill(); }
        else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }

      if ((next >= waves.length && pieces.length === 0) || elapsed > HARD_STOP_MS) { finish(); return; }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      finished = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", size);
    };
  }, [onDone]);

  return <canvas ref={ref} className="tm-confetti" aria-hidden="true" />;
}
