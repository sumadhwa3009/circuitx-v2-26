"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Invisible. While the challenge is still hidden, checks again every 30 seconds so it appears by itself at the reveal. */
export function XFactorWatch() {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) router.refresh(); }, 30_000);
    return () => clearInterval(id);
  }, [router]);
  return null;
}
