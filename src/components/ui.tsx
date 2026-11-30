"use client";

import type { ReactNode } from "react";

// ------------------------------------------------------------------- icons

const PATHS = {
  sliders: "M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4",
  play: "M8 5.5v13l11-6.5z",
  pause: "M8 5h3v14H8zM13 5h3v14h-3z",
  panelLeft: "M4 5h16v14H4zM9.5 5v14",
  panelRight: "M4 5h16v14H4zM14.5 5v14",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  move: "M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3",
  orbit: "M12 4a8 8 0 1 0 8 8M20 5v5h-5",
  left: "M9 6l-5 5 5 5M4 11h10a6 6 0 0 1 6 6",
  right: "M15 6l5 5-5 5M20 11H10a6 6 0 0 0-6 6",
  home: "M4 11l8-7 8 7M6 10v9h12v-9",
  skip: "M5 5.5v13l9-6.5zM17 5v14",
  restart: "M5 12a7 7 0 1 0 2.2-5.1M5 4v4h4",
  info: "M12 11v6M12 7.5v.5M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  chart: "M5 19V10M12 19V5M19 19v-6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  bulb: "M9.5 18h5M10.5 21h3M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.4 1.1 2.2h5c0-.8.4-1.6 1.1-2.2A6 6 0 0 0 12 3z",
  undo: "M9 7l-4 4 4 4M5 11h9a5 5 0 0 1 0 10h-3",
} as const;

export function Icon({ name, size = 16, fill }: { name: keyof typeof PATHS; size?: number; fill?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      <path d={PATHS[name]} />
    </svg>
  );
}

// ----------------------------------------------------------------- buttons

export function Button({ children, onClick, variant = "outline", disabled, title, icon, size = "md", pressed, type = "button" }: { children?: ReactNode; onClick?: () => void; variant?: "primary" | "outline" | "ghost"; disabled?: boolean; title?: string; icon?: keyof typeof PATHS; size?: "sm" | "md"; pressed?: boolean; type?: "button" | "submit" }) {
  const tone = variant === "primary" ? "bg-ink text-white hover:bg-black border-ink" : variant === "outline" ? `border-oat hover:border-ink ${pressed ? "border-ink bg-ink/8" : "bg-paper"}` : `border-transparent hover:bg-ink/5 ${pressed ? "bg-ink/8" : ""}`;
  const pad = size === "sm" ? (children ? "h-7 px-2.5 text-[12.5px]" : "h-7 w-7 justify-center") : children ? "h-8 px-3.5 text-[13px]" : "h-8 w-8 justify-center";
  return (
    <button type={type} title={title} aria-label={children ? undefined : title} aria-pressed={pressed} disabled={disabled} onClick={onClick} className={`inline-flex items-center gap-1.5 rounded-full border font-medium leading-none transition-colors ${tone} ${pad}`}>
      {icon && <Icon name={icon} size={size === "sm" ? 14 : 15} fill={icon === "play" || icon === "pause"} />}
      {children}
    </button>
  );
}

// ------------------------------------------------------------ form pieces

export function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-4 last:border-0">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-char">{title}</h3>
      {hint && <p className="mt-1 text-[12px] leading-snug text-char">{hint}</p>}
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

export function Row({ label, children, sub }: { label: string; children: ReactNode; sub?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[13px] font-medium">{label}</div>
        {sub && <div className="text-[11.5px] leading-snug text-char">{sub}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Stepper({ value, onChange, min, max, step = 1, format, label, compact }: { value: number; onChange: (v: number) => void; min: number; max: number; step?: number; format?: (v: number) => string; label: string; compact?: boolean }) {
  const set = (v: number) => onChange(Math.max(min, Math.min(max, Math.round(v * 100) / 100)));
  const btn = `grid place-items-center rounded-full leading-none text-char hover:bg-ink/8 hover:text-ink ${compact ? "h-6 w-5" : "h-7 w-7 text-[16px]"}`;
  return (
    <div className="inline-flex items-center rounded-full border border-oat bg-white">
      <button aria-label={`Less: ${label}`} disabled={value <= min} onClick={() => set(value - step)} className={btn}>
        −
      </button>
      <span className={`num text-center text-[13px] ${compact ? "w-4" : "min-w-[3.2rem] px-1"} ${compact && value === 0 ? "text-oat" : ""}`}>{format ? format(value) : value}</span>
      <button aria-label={`More: ${label}`} disabled={value >= max} onClick={() => set(value + step)} className={btn}>
        +
      </button>
    </div>
  );
}

export function Segmented<T extends string | number>({ value, onChange, options, label, size = "md" }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string; size?: "sm" | "md" }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-full border border-oat bg-white p-0.5">
      {options.map((o) => (
        <button key={String(o.value)} role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)} className={`rounded-full ${size === "sm" ? "px-2 py-0.5 text-[12px]" : "px-2.5 py-1 text-[12.5px]"} font-medium transition-colors ${o.value === value ? "bg-ink text-white" : "text-char hover:text-ink"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A change against the baseline. `better` decides the colour, not the sign. */
export function Delta({ text, better }: { text: string; better: boolean | null }) {
  return <span className={`num inline-flex items-center rounded-full px-1.5 py-0.5 text-[11.5px] font-medium leading-none ${better === null ? "bg-ink/6 text-char" : better ? "bg-green-soft text-good" : "bg-bad-soft text-bad"}`}>{text}</span>;
}
