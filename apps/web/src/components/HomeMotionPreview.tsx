"use client";

import { useEffect, useRef, useState } from "react";
import { ASSETS } from "@nearspace/shared";

/**
 * Interactive top-down office preview in motion for the Home hero.
 * Rendered directly on top of the real Studio map (`/assets/map-preview-studio.webp`, 832×576 px)
 * showing teammates walking between Engineering, Central Lounge, and Meeting Room A.
 * Respects `prefers-reduced-motion: reduce`.
 */
export function HomeMotionPreview() {
  const [playing, setPlaying] = useState(() => {
    if (typeof window === "undefined") return true;
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
  const [phase, setPhase] = useState(0.45);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!playing) return;
    let start: number | null = null;
    const duration = 9000;
    const tick = (ts: number) => {
      if (start === null) start = ts;
      const p = ((ts - start) % duration) / duration;
      setPhase(p);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [playing]);

  // Avatar A ("You") walks from Engineering corridor (260, 290) into Central Lounge (395, 290)
  const t = phase < 0.5 ? phase * 2 : (1 - phase) * 2;
  const smooth = t * t * (3 - 2 * t);
  const ax = 258 + smooth * 135;
  const ay = 285 - Math.sin(smooth * Math.PI) * 16;
  // Avatar B ("Maya") sits/waits in Central Lounge (450, 285)
  const bx = 450;
  const by = 285;
  const dist = Math.hypot(ax - bx, ay - by);
  const connected = dist < 130;
  const vol = connected ? Math.max(0.25, Math.min(1, 1 - (dist - 40) / 120)) : 0;

  // Avatar C ("Sam") walks through Meeting Room A's sliding door (660, 325 -> 660, 235)
  const cx = 660;
  const cy = 335 - smooth * 105;
  const inRoom = cy < 285;

  return (
    <div
      data-testid="home-motion-preview"
      className="relative overflow-hidden rounded-2xl border border-border bg-[#e3d4bc] shadow-md dark:border-border-strong"
    >
      {/* Top overlay status */}
      <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-zinc-900/85 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur">
          Studio Floor · 3 online
        </span>
        <span
          className={`rounded-full px-2.5 py-1 text-[11px] font-medium backdrop-blur transition ${
            connected ? "bg-emerald-600/90 text-white" : "bg-zinc-900/75 text-white/80"
          }`}
        >
          {connected ? `Connected to Maya · ${Math.round(vol * 100)}%` : "Walk closer to talk"}
        </span>
      </div>

      <button
        type="button"
        onClick={() => setPlaying((p) => !p)}
        aria-label={playing ? "Pause preview animation" : "Play preview animation"}
        className="absolute right-3 top-3 z-10 rounded-full bg-zinc-900/80 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {playing ? "Pause" : "Play"}
      </button>

      <svg
        viewBox="0 0 832 576"
        className="block aspect-[832/576] w-full select-none"
        role="img"
        aria-label="Animated preview of avatars walking in the real Studio map and connecting by proximity"
      >
        {/* Real rendered Studio map */}
        <image
          href={ASSETS.mapPreviews.studio}
          x="0"
          y="0"
          width="832"
          height="576"
          style={{ imageRendering: "pixelated" }}
        />

        {/* Proximity ring around Avatar A */}
        <circle
          cx={ax}
          cy={ay}
          r="112"
          fill={connected ? "rgba(37, 99, 235, 0.14)" : "rgba(37, 99, 235, 0.05)"}
          stroke={connected ? "#2563eb" : "#64748b"}
          strokeOpacity={connected ? 0.6 : 0.3}
          strokeWidth="2"
          strokeDasharray="6 5"
        />

        {/* Connection beam when connected */}
        {connected && (
          <line
            x1={ax}
            y1={ay}
            x2={bx}
            y2={by}
            stroke="#16a34a"
            strokeWidth="3"
            strokeDasharray="5 4"
          />
        )}

        {/* Private room badge when Sam enters Meeting Room A */}
        {inRoom && (
          <g>
            <rect x="604" y="254" width="144" height="24" rx="7" fill="#0f172a" fillOpacity="0.9" />
            <text x="676" y="270" textAnchor="middle" fontSize="11" fontWeight="600" fill="#38bdf8">
              Isolated LiveKit room
            </text>
          </g>
        )}

        {/* Avatar A (You) */}
        <g transform={`translate(${ax}, ${ay})`}>
          <circle r="16" fill="#2563eb" stroke="#ffffff" strokeWidth="3" />
          <circle cx="-5" cy="-2" r="2.2" fill="#ffffff" />
          <circle cx="5" cy="-2" r="2.2" fill="#ffffff" />
          <rect x="-22" y="-36" width="44" height="17" rx="6" fill="#18191b" fillOpacity="0.9" />
          <text x="0" y="-24" textAnchor="middle" fontSize="11" fontWeight="600" fill="#ffffff">
            You
          </text>
        </g>

        {/* Avatar B (Maya) */}
        <g transform={`translate(${bx}, ${by})`}>
          <circle r="16" fill="#0d9488" stroke="#ffffff" strokeWidth="3" />
          <circle cx="-5" cy="-2" r="2.2" fill="#ffffff" />
          <circle cx="5" cy="-2" r="2.2" fill="#ffffff" />
          <rect x="-26" y="-36" width="52" height="17" rx="6" fill="#18191b" fillOpacity="0.9" />
          <text x="0" y="-24" textAnchor="middle" fontSize="11" fontWeight="600" fill="#ffffff">
            Maya
          </text>
        </g>

        {/* Avatar C (Sam entering Meeting Room A) */}
        <g transform={`translate(${cx}, ${cy})`}>
          <circle r="15" fill="#d97706" stroke="#ffffff" strokeWidth="3" />
          <circle cx="-4.5" cy="-2" r="2.2" fill="#ffffff" />
          <circle cx="4.5" cy="-2" r="2.2" fill="#ffffff" />
          <rect x="-22" y="-35" width="44" height="17" rx="6" fill="#18191b" fillOpacity="0.9" />
          <text x="0" y="-23" textAnchor="middle" fontSize="11" fontWeight="600" fill="#ffffff">
            Sam
          </text>
        </g>
      </svg>
    </div>
  );
}
