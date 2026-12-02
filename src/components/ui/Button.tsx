import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "primary" | "secondary" | "gold" | "ghost" | "outline";
type ButtonSize = "sm" | "md" | "lg" | "pos";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-white hover:bg-primary-hover shadow-xs focus-visible:ring-primary/40",
  secondary:
    "bg-primary-soft text-forest-900 hover:bg-[#d7e6db] border border-primary-border focus-visible:ring-primary/30",
  gold:
    "bg-gold text-white hover:bg-gold-hover shadow-xs focus-visible:ring-gold/40",
  outline:
    "bg-surface text-ink border border-border hover:bg-surface-muted focus-visible:ring-primary/30",
  ghost:
    "bg-transparent text-ink-secondary hover:bg-surface-muted hover:text-ink focus-visible:ring-primary/30",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs rounded-lg gap-1.5",
  md: "h-10 px-4 text-sm rounded-lg gap-2",
  lg: "h-11 px-5 text-sm rounded-xl gap-2",
  pos: "min-h-12 px-5 py-3 text-[15px] font-semibold rounded-xl gap-2.5",
};

export function Button({
  type = "button",
  variant = "primary",
  size = "md",
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex items-center justify-center font-medium transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50",
        variantClasses[variant],
        sizeClasses[size],
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
