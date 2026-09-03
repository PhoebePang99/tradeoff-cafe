"use client";

import { forwardRef, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "ink" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** `primary` is marigold and there is only ever one per surface. */
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Disables the button and shows a working indicator without changing its width. */
  loading?: boolean;
  icon?: ReactNode;
  iconPosition?: "start" | "end";
  fullWidth?: boolean;
}

/**
 * globals.css declares `.btn` outside any Tailwind layer, so unlayered padding
 * beats any `px-*` utility. Geometry is therefore set inline, which also lets a
 * primary and a secondary button of the same `size` line up — the CSS defaults
 * make `.btn-primary` taller than `.btn`.
 */
const SIZE_STYLE: Record<ButtonSize, CSSProperties> = {
  sm: { padding: "8px 16px", fontSize: 14 },
  md: { padding: "12px 24px", fontSize: 16 },
  lg: { padding: "16px 32px", fontSize: 17 },
};

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: "btn btn-primary",
  secondary: "btn",
  ink: "btn btn-ink",
  ghost: "btn",
};

const GHOST_STYLE: CSSProperties = { borderColor: "transparent", background: "transparent" };

/** Ring colours differ on the ink fill, where an ink spinner would vanish. */
function spinnerClass(variant: ButtonVariant): string {
  return variant === "ink"
    ? "border-char border-t-bone"
    : "border-oat border-t-ink";
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "secondary",
    size = "md",
    loading = false,
    icon,
    iconPosition = "start",
    fullWidth = false,
    disabled,
    className = "",
    style,
    children,
    type = "button",
    ...rest
  },
  ref,
) {
  const composedStyle: CSSProperties = {
    ...SIZE_STYLE[size],
    ...(variant === "ghost" ? GHOST_STYLE : null),
    ...(fullWidth ? { width: "100%" } : null),
    ...style,
  };

  const spinner = (
    <span
      aria-hidden="true"
      className={`inline-block h-[1em] w-[1em] shrink-0 animate-spin rounded-full border-2 ${spinnerClass(variant)}`}
    />
  );

  return (
    <button
      ref={ref}
      type={type}
      className={`${VARIANT_CLASS[variant]} ${className}`.trim()}
      style={composedStyle}
      disabled={disabled ?? loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? spinner : icon && iconPosition === "start" ? <span aria-hidden="true">{icon}</span> : null}
      {children}
      {!loading && icon && iconPosition === "end" ? <span aria-hidden="true">{icon}</span> : null}
    </button>
  );
});
