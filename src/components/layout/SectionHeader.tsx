import type { ReactNode } from "react";

export interface SectionHeaderProps {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  level?: 2 | 3;
  /** Adds the 1px ink rule above the header used between page sections. */
  rule?: boolean;
  className?: string;
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  actions,
  level = 2,
  rule = false,
  className = "",
}: SectionHeaderProps) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <div className={`${rule ? "hairline pt-6" : ""} ${className}`.trim()}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          {eyebrow ? <p className="caption mb-1.5">{eyebrow}</p> : null}
          {/* h2/h3 sizes come from unlayered element rules, so they are set here. */}
          <Heading style={{ margin: 0, fontSize: level === 2 ? 30 : 24, lineHeight: 1.14 }}>
            {title}
          </Heading>
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
      {description ? (
        <p className="max-w-[70ch] text-[15px] text-char" style={{ margin: "10px 0 0" }}>
          {description}
        </p>
      ) : null}
    </div>
  );
}
