import type { CSSProperties, HTMLAttributes, ReactNode } from "react";

export type CardVariant = "surface" | "warm" | "ink";
export type CardPadding = "none" | "sm" | "md" | "lg";

export interface CardProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  variant?: CardVariant;
  padding?: CardPadding;
  /** Small uppercase kicker above the title. */
  eyebrow?: ReactNode;
  title?: ReactNode;
  /** Buttons or tags pinned to the right of the header row. */
  actions?: ReactNode;
  /** Heading level for the title so pages keep a sane outline. */
  headingLevel?: 2 | 3 | 4;
  as?: "div" | "section" | "article" | "aside";
}

const VARIANT_CLASS: Record<CardVariant, string> = {
  surface: "card",
  warm: "card-warm",
  ink: "card-ink",
};

/** `.card` padding is unlayered CSS, so Tailwind `p-*` cannot override it. */
const PADDING: Record<CardPadding, number> = { none: 0, sm: 16, md: 24, lg: 32 };

export function Card({
  variant = "surface",
  padding = "md",
  eyebrow,
  title,
  actions,
  headingLevel = 3,
  as: Tag = "section",
  className = "",
  style,
  children,
  ...rest
}: CardProps) {
  const Heading = `h${headingLevel}` as "h2" | "h3" | "h4";
  const hasHeader = Boolean(eyebrow || title || actions);

  const composedStyle: CSSProperties = {
    padding: PADDING[padding],
    // A warm card shares the canvas colour, so it needs a quiet edge to read as
    // a container when it is not nested inside a white card.
    ...(variant === "warm" ? { borderColor: "var(--oat)" } : null),
    ...style,
  };

  return (
    <Tag className={`${VARIANT_CLASS[variant]} ${className}`.trim()} style={composedStyle} {...rest}>
      {hasHeader ? (
        <header className="mb-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            {eyebrow ? <p className="caption mb-1">{eyebrow}</p> : null}
            {/* Element selectors for h2/h3 are unlayered CSS, so the size is set inline. */}
            {title ? (
              <Heading style={{ margin: 0, fontSize: 22, lineHeight: 1.2 }}>{title}</Heading>
            ) : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      {children}
    </Tag>
  );
}
