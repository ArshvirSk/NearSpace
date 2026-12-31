"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Interactive top-down office preview in motion for the Home hero.
 * Shows two teammates walking together (proximity audio ring lighting up)
 * and a third entering a private glass meeting room. Respects reduced motion.
 */
export function HomeMotionPreview() {
  const [playing, setPlaying] = useState(() => {
    if (typeof window === "undefined") return true;
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
  const [phase, setPhase] = useState(0.45); // 0..1 continuous loop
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

  // Avatar A walks from left desks (150, 210) toward central lounge (310, 200) and back.
  const t = phase < 0.5 ? phase * 2 : (1 - phase) * 2;
  const smooth = t * t * (3 - 2 * t);
  const ax = 155 + smooth * 140;
  const ay = 205 - Math.sin(smooth * Math.PI) * 14;
  // Avatar B waits near lounge (355, 200)
  const bx = 355;
  const by = 200;
  const dist = Math.hypot(ax - bx, ay - by);
  const connected = dist < 115;
  const vol = connected ? Math.max(0.25, Math.min(1, 1 - (dist - 40) / 110)) : 0;

  // Avatar C walks into Meeting Room A on the right (560, 145)
  const cx = 505 + smooth * 85;
  const cy = 200 - smooth * 65;
  const inRoom = cx > 548 && cy < 178;

  return (
    <div
      data-testid="home-motion-preview"
      className="relative overflow-hidden rounded-2xl border border-border bg-[#dfd3be] shadow-md dark:border-border-strong"
    >
      {/* Top overlay status */}
      <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-zinc-900/85 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur">
          Studio Floor · 3 online
        </span>
        <span
          className={`rounded-full px-2.5 py-1 text-[11px] font-medium backdrop-blur transition ${
            connected ? "bg-emerald-600/90 text-white" : "bg-zinc-900/70 text-white/75"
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
        viewBox="0 0 720 340"
        className="block aspect-[720/340] w-full select-none"
        role="img"
        aria-label="Animated preview of avatars walking in Nearspace and connecting by proximity"
      >
        {/* Warm oak floor */}
        <defs>
          <pattern id="home-oak" width="32" height="32" patternUnits="userSpaceOnUse">
            <rect width="32" height="32" fill="#e5d9c3" />
            <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#d5c6ab" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="720" height="340" fill="url(#home-oak)" />
        <rect
          x="10"
          y="10"
          width="700"
          height="320"
          rx="12"
          fill="none"
          stroke="#4a3f35"
          strokeWidth="12"
        />

        {/* Engineering Team Zone (left) */}
        <rect
          x="32"
          y="36"
          width="210"
          height="268"
          rx="12"
          fill="#2563eb"
          fillOpacity="0.14"
          stroke="#2563eb"
          strokeOpacity="0.35"
          strokeDasharray="6 4"
        />
        <text x="50" y="60" fontSize="12" fontWeight="700" fill="#1e3a8a">
          Engineering
        </text>
        {/* Desks */}
        <rect x="52" y="82" width="76" height="26" rx="4" fill="#8b6b4a" />
        <rect x="64" y="88" width="20" height="10" rx="2" fill="#1e293b" />
        <rect x="96" y="88" width="20" height="10" rx="2" fill="#1e293b" />
        <rect x="52" y="142" width="76" height="26" rx="4" fill="#8b6b4a" />
        <rect x="64" y="148" width="20" height="10" rx="2" fill="#1e293b" />
        <rect x="96" y="148" width="20" height="10" rx="2" fill="#1e293b" />

        {/* Central Lounge Rug */}
        <rect
          x="275"
          y="112"
          width="195"
          height="168"
          rx="14"
          fill="#b45309"
          fillOpacity="0.14"
          stroke="#b45309"
          strokeOpacity="0.3"
        />
        <text x="342" y="134" fontSize="12" fontWeight="700" fill="#78350f">
          Lounge
        </text>
        {/* Sofas & coffee table */}
        <rect x="315" y="146" width="110" height="18" rx="6" fill="#2f6f55" />
        <rect x="340" y="242" width="60" height="22" rx="4" fill="#7c5b3b" />

        {/* Private Meeting Room A (right) */}
        <rect
          x="524"
          y="36"
          width="164"
          height="156"
          rx="10"
          fill="#0ea5e9"
          fillOpacity="0.15"
          stroke="#334155"
          strokeWidth="6"
        />
        {/* Glass door */}
        <rect x="521" y={inRoom ? "132" : "148"} width="6" height="32" rx="2" fill="#38bdf8" />
        <text x="540" y="60" fontSize="12" fontWeight="700" fill="#0f172a">
          Room A · Private
        </text>
        <rect x="562" y="88" width="88" height="44" rx="10" fill="#5c4938" />
        {inRoom && (
          <g>
            <rect
              x="542"
              y="160"
              width="128"
              height="22"
              rx="6"
              fill="#0f172a"
              fillOpacity="0.88"
            />
            <text x="606" y="175" textAnchor="middle" fontSize="10" fontWeight="600" fill="#38bdf8">
              Isolated LiveKit room
            </text>
          </g>
        )}

        {/* Focus Zone (bottom-right) */}
        <rect
          x="524"
          y="214"
          width="164"
          height="90"
          rx="10"
          fill="#16a34a"
          fillOpacity="0.15"
          stroke="#15803d"
          strokeOpacity="0.4"
          strokeDasharray="5 4"
        />
        <text x="540" y="238" fontSize="12" fontWeight="700" fill="#14532d">
          Focus Zone · Quiet
        </text>

        {/* Proximity ring around Avatar A */}
        <circle
          cx={ax}
          cy={ay}
          r="92"
          fill={connected ? "rgba(37, 99, 235, 0.11)" : "rgba(37, 99, 235, 0.04)"}
          stroke={connected ? "#2563eb" : "#64748b"}
          strokeOpacity={connected ? 0.55 : 0.25}
          strokeWidth="1.5"
          strokeDasharray="5 4"
        />

        {/* Connection beam when connected */}
        {connected && (
          <line
            x1={ax}
            y1={ay}
            x2={bx}
            y2={by}
            stroke="#16a34a"
            strokeWidth="2.5"
            strokeDasharray="4 3"
          />
        )}

        {/* Avatar A (You) */}
        <g transform={`translate(${ax}, ${ay})`}>
          <circle r="14" fill="#2563eb" stroke="#ffffff" strokeWidth="2.5" />
          <circle cx="-4" cy="-2" r="2" fill="#ffffff" />
          <circle cx="4" cy="-2" r="2" fill="#ffffff" />
          <rect x="-20" y="-32" width="40" height="15" rx="5" fill="#18191b" fillOpacity="0.88" />
          <text x="0" y="-21" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#ffffff">
            You
          </text>
        </g>

        {/* Avatar B (Maya) */}
        <g transform={`translate(${bx}, ${by})`}>
          <circle r="14" fill="#0d9488" stroke="#ffffff" strokeWidth="2.5" />
          <circle cx="-4" cy="-2" r="2" fill="#ffffff" />
          <circle cx="4" cy="-2" r="2" fill="#ffffff" />
          <rect x="-24" y="-32" width="48" height="15" rx="5" fill="#18191b" fillOpacity="0.88" />
          <text x="0" y="-21" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#ffffff">
            Maya
          </text>
        </g>

        {/* Avatar C (Sam entering Room A) */}
        <g transform={`translate(${cx}, ${cy})`}>
          <circle r="13" fill="#d97706" stroke="#ffffff" strokeWidth="2.5" />
          <circle cx="-4" cy="-2" r="2" fill="#ffffff" />
          <circle cx="4" cy="-2" r="2" fill="#ffffff" />
          <rect x="-20" y="-31" width="40" height="15" rx="5" fill="#18191b" fillOpacity="0.88" />
          <text x="0" y="-20" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#ffffff">
            Sam
          </text>
        </g>
      </svg>
    </div>
  );
}
