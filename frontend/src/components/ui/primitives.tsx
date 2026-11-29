import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-emerald-600 text-white hover:bg-emerald-500 shadow-xs",
        navy:
          "bg-[#27272a] text-[#fafafa] hover:bg-[#3f3f46] border border-[#3f3f46] shadow-xs",
        outline:
          "border border-[#27272a] bg-[#121214] text-[#fafafa] hover:bg-[#18181b] hover:border-[#3f3f46]",
        ghost:
          "text-[#a1a1aa] hover:bg-[#18181b] hover:text-[#fafafa]",
        danger:
          "border border-rose-500/30 bg-rose-950/40 text-rose-300 hover:bg-rose-900/50",
        amber:
          "bg-amber-600 text-white hover:bg-amber-500 shadow-xs",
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
        blue: "bg-emerald-950/40 text-emerald-300 border-emerald-500/30",
        navy: "bg-[#27272a] text-[#fafafa] border-[#3f3f46]",
        green: "bg-emerald-950/50 text-emerald-300 border-emerald-500/30",
        amber: "bg-amber-950/50 text-amber-300 border-amber-500/30",
        red: "bg-rose-950/50 text-rose-300 border-rose-500/30",
        neutral: "bg-[#18181b] text-[#e4e4e7] border-[#27272a]",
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
