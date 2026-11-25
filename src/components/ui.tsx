"use client";

import type { ReactNode } from "react";

export function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="border-b border-ink/15 px-4 py-4">
      <h2 className="slab text-[17px] leading-tight">{title}</h2>
      {hint && <p className="mt-0.5 text-[12px] text-char">{hint}</p>}
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

export function Row({ label, children, sub }: { label: string; children: ReactNode; sub?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[13px] font-medium">{label}</div>
        {sub && <div className="text-[11.5px] text-char">{sub}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Stepper({ value, onChange, min, max, step = 1, format, label }: { value: number; onChange: (v: number) => void; min: number; max: number; step?: number; format?: (v: number) => string; label: string }) {
  const set = (v: number) => onChange(Math.max(min, Math.min(max, Math.round(v * 100) / 100)));
  return (
    <div className="inline-flex items-center rounded-full border border-ink bg-white">
      <button aria-label={`Less: ${label}`} disabled={value <= min} onClick={() => set(value - step)} className="grid h-7 w-7 place-items-center rounded-full text-[16px] leading-none hover:bg-marigold">
        −
      </button>
      <span className="num min-w-[3.1rem] px-1 text-center text-[13px]">{format ? format(value) : value}</span>
      <button aria-label={`More: ${label}`} disabled={value >= max} onClick={() => set(value + step)} className="grid h-7 w-7 place-items-center rounded-full text-[16px] leading-none hover:bg-marigold">
        +
      </button>
    </div>
  );
}

export function Segmented<T extends string | number>({ value, onChange, options, label, size = "md" }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string; size?: "sm" | "md" }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-full border border-ink bg-white p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`rounded-full ${size === "sm" ? "px-2 py-0.5 text-[12px]" : "px-2.5 py-1 text-[12.5px]"} font-medium ${o.value === value ? "bg-ink text-white" : "hover:bg-marigold"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Pill({ children, onClick, primary, disabled, title }: { children: ReactNode; onClick?: () => void; primary?: boolean; disabled?: boolean; title?: string }) {
  return (
    <button title={title} disabled={disabled} onClick={onClick} className={`rounded-full border border-ink px-3.5 py-1.5 text-[13px] font-bold leading-none ${primary ? "bg-marigold hover:bg-[#ffe44d]" : "bg-white hover:bg-marigold"}`}>
      {children}
    </button>
  );
}
