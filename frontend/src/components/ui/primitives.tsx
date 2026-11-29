import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--z-blue-500)] disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--z-blue-500)] text-white hover:bg-[var(--z-blue-700)] shadow-xs",
        navy:
          "bg-[var(--z-blue-900)] text-white hover:bg-[var(--z-blue-700)] shadow-xs",
        outline:
          "border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--z-ink-900)] hover:bg-[var(--surface-card-alt)] hover:border-[var(--border-default)]",
        ghost:
          "text-[var(--z-ink-700)] hover:bg-[var(--surface-card-alt)] hover:text-[var(--z-ink-900)]",
        danger:
          "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100",
        amber:
          "bg-amber-600 text-white hover:bg-amber-700 shadow-xs",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 px-3 text-xs",
        lg: "h-10 px-5 text-sm",
        icon: "h-8 w-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
);
Button.displayName = "Button";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-tight border",
  {
    variants: {
      tone: {
        blue: "bg-[var(--z-blue-50)] text-[var(--z-blue-700)] border-[var(--z-blue-200)]",
        navy: "bg-[var(--z-blue-900)] text-white border-[var(--z-blue-900)]",
        green: "bg-emerald-50 text-emerald-700 border-emerald-200",
        amber: "bg-amber-50 text-amber-800 border-amber-200",
        red: "bg-rose-50 text-rose-700 border-rose-200",
        neutral: "bg-[var(--z-ink-100)] text-[var(--z-ink-700)] border-[var(--border-default)]",
      },
    },
    defaultVariants: {
      tone: "neutral",
    },
  }
);

export function Badge({
  className,
  tone,
  children,
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return (
    <span className={cn(badgeVariants({ tone }), className)}>{children}</span>
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "flex h-9 w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-sm text-[var(--z-ink-900)] placeholder:text-[var(--z-ink-500)] focus:border-[var(--z-blue-500)] focus:outline-none focus:ring-1 focus:ring-[var(--z-blue-500)]",
        className
      )}
      {...props}
    />
  );
}

export function Textarea({
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "flex min-h-[84px] w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-sm text-[var(--z-ink-900)] placeholder:text-[var(--z-ink-500)] focus:border-[var(--z-blue-500)] focus:outline-none focus:ring-1 focus:ring-[var(--z-blue-500)]",
        className
      )}
      {...props}
    />
  );
}
