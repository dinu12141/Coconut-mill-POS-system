import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

type BadgeVariant = "neutral" | "primary" | "gold" | "danger" | "outline";

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  children: ReactNode;
}

const variantStyles: Record<BadgeVariant, string> = {
  neutral: "bg-surface-muted text-ink-secondary border border-border",
  primary: "bg-primary-soft text-forest-900 border border-primary-border",
  gold: "bg-gold-soft text-[#8F5F14] border border-gold-border",
  danger: "bg-red-50 text-red-700 border border-red-200",
  outline: "bg-transparent text-ink-secondary border border-border",
};

export function Badge({
  variant = "neutral",
  className,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold leading-5",
        variantStyles[variant],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}
